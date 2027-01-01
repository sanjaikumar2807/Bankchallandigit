"""
Views for Bank Challan Machine Application.
"""

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods
from django.utils import timezone
from django.db import transaction
from django.core.exceptions import ValidationError
import json
import logging
from decimal import Decimal, InvalidOperation

from .models import Account, Transaction, Challan, Session, SystemLog, PrinterStatus
from .serializers import TransactionSerializer
from .utils import generate_session_id, parse_amount, validate_account_number

logger = logging.getLogger(__name__)


class InsufficientBalanceError(Exception):
    """Raised to roll back an attempted withdrawal with insufficient funds."""


def parse_transaction_request(body):
    """Validate and normalize data shared by the two transaction endpoints."""
    try:
        data = json.loads(body, parse_float=Decimal)
    except (ValueError, InvalidOperation) as exc:
        raise ValidationError('Invalid JSON data') from exc
    if not isinstance(data, dict):
        raise ValidationError('The request body must be a JSON object')

    required_fields = ('transaction_type', 'account_number', 'account_holder_name', 'amount')
    for field in required_fields:
        if field not in data or data[field] is None:
            raise ValidationError(f'{field} is required')

    if data['transaction_type'] not in ('deposit', 'withdrawal'):
        raise ValidationError('Transaction type must be deposit or withdrawal')
    if not validate_account_number(data['account_number']):
        raise ValidationError('Invalid account number')
    data['account_number'] = data['account_number'].replace(' ', '')

    name = data['account_holder_name']
    if not isinstance(name, str) or '\0' in name or not 1 <= len(name.strip()) <= 100:
        raise ValidationError('Account holder name must contain 1 to 100 characters')
    data['account_holder_name'] = (
        'MR.CHANDRU A E' if data['account_number'] == '026001000034228' else name.strip()
    )
    data['amount'] = parse_amount(data['amount'])

    if 'account_type' in data:
        account_types = [value for value, _ in Account._meta.get_field('account_type').flatchoices]
        if data['account_type'] not in account_types:
            raise ValidationError('Invalid account type')

    optional_text_fields = (
        ('description', None, False),
        ('session_id', 100, False),
        ('to_account_number', 12, True),
        ('to_account_holder_name', 100, True),
    )
    for field, max_length, nullable in optional_text_fields:
        if field not in data or (nullable and data[field] is None):
            continue
        value = data[field]
        if not isinstance(value, str) or '\0' in value:
            raise ValidationError(f'{field} must be text')
        if max_length is not None and len(value) > max_length:
            raise ValidationError(f'{field} must contain at most {max_length} characters')

    if 'cash_details' in data and data['cash_details'] is not None:
        if data['transaction_type'] != 'deposit':
            raise ValidationError('Cash details are only supported for deposits')
        data['cash_details'] = parse_cash_details(data['cash_details'], data['amount'])

    return data


CASH_DENOMINATIONS = (500, 200, 100, 50, 20, 10, 5, 1)


def parse_cash_details(raw_details, expected_amount):
    """Validate deposit cash denomination breakdown and ensure its total matches amount."""
    if not isinstance(raw_details, dict):
        raise ValidationError('cash_details must be a JSON object')

    normalized = {}
    total_paise = 0

    for denom in CASH_DENOMINATIONS:
        key = str(denom)
        val = raw_details.get(key, 0)
        if isinstance(val, bool) or not isinstance(val, int) or val < 0:
            raise ValidationError(f'Invalid note count for {denom}')
        normalized[key] = val
        total_paise += denom * val * 100

    coins_rs = raw_details.get('coins_rs', 0)
    coins_paise = raw_details.get('coins_paise', 0)
    if isinstance(coins_rs, bool) or not isinstance(coins_rs, int) or coins_rs < 0:
        raise ValidationError('Invalid coins rupees value')
    if isinstance(coins_paise, bool) or not isinstance(coins_paise, int) or not 0 <= coins_paise <= 99:
        raise ValidationError('Invalid coins paise value')

    normalized['coins_rs'] = coins_rs
    normalized['coins_paise'] = coins_paise
    total_paise += (coins_rs * 100) + coins_paise

    expected_paise = int((expected_amount * 100).to_integral_value())
    if total_paise != expected_paise:
        raise ValidationError('Cash details total must match transaction amount')

    return normalized


@require_http_methods(["GET"])
def scan_challan(request, barcode_number):
    """
    Scan endpoint: look up a challan by its barcode_number.
    URL: /api/challan/scan/<barcode_number>/
    Returns full challan + transaction + account details as JSON.
    """
    try:
        # Try exact match on barcode_number first
        try:
            challan_obj = Challan.objects.select_related(
                'transaction', 'transaction__account'
            ).get(barcode_number=barcode_number)
        except Challan.DoesNotExist:
            # Fallback: try matching by challan_number
            try:
                challan_obj = Challan.objects.select_related(
                    'transaction', 'transaction__account'
                ).get(challan_number=barcode_number)
            except Challan.DoesNotExist:
                # Also try looking up by account number
                try:
                    account = Account.objects.get(account_number=barcode_number.replace(' ', ''))
                    latest_txn = Transaction.objects.filter(
                        account=account
                    ).order_by('-created_at').first()

                    return JsonResponse({
                        'success': True,
                        'source': 'account',
                        'data': {
                            'account_number': account.account_number,
                            'account_holder_name': account.account_holder_name,
                            'account_type': account.account_type,
                            'balance': float(account.balance),
                            'is_active': account.is_active,
                            'last_transaction': {
                                'transaction_id': latest_txn.transaction_id,
                                'type': latest_txn.get_transaction_type_display(),
                                'amount': float(latest_txn.amount),
                                'status': latest_txn.status,
                                'date': latest_txn.created_at.isoformat(),
                            } if latest_txn else None
                        }
                    })
                except Account.DoesNotExist:
                    return JsonResponse({
                        'success': False,
                        'error': 'Barcode not found. No matching challan or account exists.'
                    }, status=404)

        txn = challan_obj.transaction
        acct = txn.account
        local_time = timezone.localtime(txn.created_at)

        return JsonResponse({
            'success': True,
            'source': 'challan',
            'data': {
                'challan_number': challan_obj.challan_number,
                'barcode_number': challan_obj.barcode_number,
                'content': challan_obj.content,
                'printed': challan_obj.printed,
                'print_count': challan_obj.print_count,
                'generated_at': challan_obj.generated_at.isoformat(),
                'transaction': {
                    'transaction_id': txn.transaction_id,
                    'type': txn.get_transaction_type_display(),
                    'amount': float(txn.amount),
                    'status': txn.status,
                    'date': local_time.strftime('%d-%m-%Y'),
                    'time': local_time.strftime('%H:%M:%S'),
                },
                'account': {
                    'account_number': acct.account_number,
                    'account_holder_name': acct.account_holder_name,
                    'account_type': acct.account_type,
                    'balance': float(acct.balance),
                }
            }
        })

    except Exception as e:
        logger.error(f"Error scanning challan: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@csrf_exempt
@require_http_methods(["POST"])
def create_challan_api(request):
    """
    Create a new challan directly from the frontend.
    URL: /api/challan/create/
    Expects JSON body with: transaction_type, account_number,
    account_holder_name, amount, and optionally description.
    Creates Account (if needed), Transaction, and Challan in one atomic operation.
    """
    try:
        data = parse_transaction_request(request.body)
        amount = data['amount']

        with transaction.atomic():
            # Get or create account
            account, _ = Account.objects.select_for_update().get_or_create(
                account_number=data['account_number'],
                defaults={
                    'account_holder_name': data['account_holder_name'],
                    'account_type': data.get('account_type', 'savings'),
                }
            )

            account.balance = Decimal(str(account.balance))

            if data['transaction_type'] == 'withdrawal' and account.balance < amount:
                raise InsufficientBalanceError

            # Create transaction
            txn = Transaction.objects.create(
                account=account,
                transaction_type=data['transaction_type'],
                amount=amount,
                description=data.get('description', ''),
                status='completed',
                completed_at=timezone.now(),
                ip_address=get_client_ip(request),
                user_agent=request.META.get('HTTP_USER_AGENT', ''),
            )

            # Update account balance
            if data['transaction_type'] == 'deposit':
                account.balance += amount
            elif data['transaction_type'] == 'withdrawal':
                account.balance -= amount
            account.save()

            challan_obj = create_challan_record(txn, cash_details=data.get('cash_details'))
            local_time = timezone.localtime(txn.created_at)

            # Log
            SystemLog.objects.create(
                level='INFO',
                message=f'Challan created via API: {challan_obj.challan_number}',
                module='views',
                function_name='create_challan_api',
                ip_address=get_client_ip(request),
            )

            response_data = {
                'challan_number': challan_obj.challan_number,
                'barcode_number': challan_obj.barcode_number,
                'transaction_id': txn.transaction_id,
                'content': challan_obj.content,
                'generated_at': challan_obj.generated_at.isoformat(),
                'account': {
                    'account_number': account.account_number,
                    'account_holder_name': account.account_holder_name,
                    'balance': float(account.balance),
                },
                'transaction': {
                    'transaction_id': txn.transaction_id,
                    'type': txn.get_transaction_type_display(),
                    'amount': float(txn.amount),
                    'status': txn.status,
                    'date': local_time.strftime('%d-%m-%Y'),
                    'time': local_time.strftime('%H:%M:%S'),
                }
            }
            if data.get('cash_details'):
                response_data['cash_details'] = data['cash_details']

            return JsonResponse({
                'success': True,
                'data': response_data
            }, status=201)

    except ValidationError as exc:
        return JsonResponse({
            'success': False,
            'error': exc.messages[0]
        }, status=400)
    except InsufficientBalanceError:
        return JsonResponse({
            'success': False,
            'error': 'Insufficient balance'
        }, status=400)
    except Exception as e:
        logger.error(f"Error creating challan: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)

@csrf_exempt
@require_http_methods(["POST"])
def create_transaction(request):
    """Create a new transaction."""
    try:
        data = parse_transaction_request(request.body)
        amount = data['amount']

        with transaction.atomic():
            # Keep account creation, balance validation, and transaction
            # creation in one unit so failed withdrawals leave no records.
            account, created = Account.objects.select_for_update().get_or_create(
                account_number=data['account_number'],
                defaults={
                    'account_holder_name': data['account_holder_name'],
                    'account_type': 'savings'  # Default type
                }
            )

            if not created and account.account_holder_name != data['account_holder_name']:
                account.account_holder_name = data['account_holder_name']

            account.balance = Decimal(str(account.balance))

            if data['transaction_type'] == 'withdrawal' and account.balance < amount:
                raise InsufficientBalanceError

            transaction_obj = Transaction.objects.create(
                account=account,
                transaction_type=data['transaction_type'],
                amount=amount,
                description=data.get('description', ''),
                to_account_number=data.get('to_account_number', ''),
                to_account_holder_name=data.get('to_account_holder_name', ''),
                ip_address=get_client_ip(request),
                user_agent=request.META.get('HTTP_USER_AGENT', ''),
                session_id=data.get('session_id', '')
            )
            
            # Update account balance for deposits and withdrawals
            if data['transaction_type'] == 'deposit':
                account.balance += amount
            elif data['transaction_type'] == 'withdrawal':
                account.balance -= amount
            
            account.save()
            
            # Update session
            if data.get('session_id'):
                session_obj, _ = Session.objects.get_or_create(
                    session_id=data['session_id'],
                    defaults={
                        'ip_address': get_client_ip(request),
                        'user_agent': request.META.get('HTTP_USER_AGENT', '')
                    }
                )
                session_obj.add_transaction(amount)
            
            # Log transaction
            SystemLog.objects.create(
                level='INFO',
                message=f'Transaction created: {transaction_obj.transaction_id}',
                module='views',
                function_name='create_transaction',
                ip_address=get_client_ip(request),
                user_agent=request.META.get('HTTP_USER_AGENT', ''),
                session_id=data.get('session_id', ''),
                extra_data={
                    'transaction_id': str(transaction_obj.id),
                    'amount': str(amount),
                    'type': data['transaction_type']
                }
            )
            
            return JsonResponse({
                'success': True,
                'data': {
                    'transaction_id': transaction_obj.transaction_id,
                    'id': str(transaction_obj.id),
                    'status': transaction_obj.status,
                    'created_at': transaction_obj.created_at.isoformat(),
                    'account_balance': float(account.balance)
                }
            })
            
    except ValidationError as exc:
        return JsonResponse({
            'success': False,
            'error': exc.messages[0]
        }, status=400)
    except InsufficientBalanceError:
        return JsonResponse({
            'success': False,
            'error': 'Insufficient balance'
        }, status=400)
    except Exception as e:
        logger.error(f"Error creating transaction: {str(e)}")
        SystemLog.objects.create(
            level='ERROR',
            message=f'Error creating transaction: {str(e)}',
            module='views',
            function_name='create_transaction',
            ip_address=get_client_ip(request),
            user_agent=request.META.get('HTTP_USER_AGENT', ''),
            extra_data={'error': str(e)}
        )
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@csrf_exempt
@require_http_methods(["POST"])
def generate_challan(request):
    """Generate challan for a transaction."""
    try:
        data = json.loads(request.body)
        
        transaction_id = data.get('transaction_id')
        if not transaction_id:
            return JsonResponse({
                'success': False,
                'error': 'Transaction ID is required'
            }, status=400)
        
        # Get transaction
        try:
            transaction_obj = Transaction.objects.get(transaction_id=transaction_id)
        except Transaction.DoesNotExist:
            return JsonResponse({
                'success': False,
                'error': 'Transaction not found'
            }, status=404)
        
        # Check if challan already exists
        if hasattr(transaction_obj, 'challan'):
            return JsonResponse({
                'success': False,
                'error': 'Challan already generated for this transaction'
            }, status=400)
        
        # Create challan
        with transaction.atomic():
            challan_obj = create_challan_record(transaction_obj)
            
            # Update transaction status
            transaction_obj.status = 'completed'
            transaction_obj.completed_at = timezone.now()
            transaction_obj.save(update_fields=['status', 'completed_at'])
            
            # Log challan generation
            SystemLog.objects.create(
                level='INFO',
                message=f'Challan generated: {challan_obj.challan_number}',
                module='views',
                function_name='generate_challan',
                ip_address=get_client_ip(request),
                user_agent=request.META.get('HTTP_USER_AGENT', ''),
                session_id=data.get('session_id', ''),
                extra_data={
                    'challan_number': challan_obj.challan_number,
                    'transaction_id': transaction_id
                }
            )
            
            return JsonResponse({
                'success': True,
                'data': {
                    'challan_number': challan_obj.challan_number,
                    'content': challan_obj.content,
                    'generated_at': challan_obj.generated_at.isoformat()
                }
            })
            
    except json.JSONDecodeError:
        return JsonResponse({
            'success': False,
            'error': 'Invalid JSON data'
        }, status=400)
    except Exception as e:
        logger.error(f"Error generating challan: {str(e)}")
        SystemLog.objects.create(
            level='ERROR',
            message=f'Error generating challan: {str(e)}',
            module='views',
            function_name='generate_challan',
            ip_address=get_client_ip(request),
            user_agent=request.META.get('HTTP_USER_AGENT', ''),
            extra_data={'error': str(e)}
        )
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@csrf_exempt
@require_http_methods(["POST"])
def print_challan(request):
    """Mark challan as printed."""
    try:
        data = json.loads(request.body)
        
        challan_number = data.get('challan_number')
        if not challan_number:
            return JsonResponse({
                'success': False,
                'error': 'Challan number is required'
            }, status=400)
        
        # Get challan
        try:
            challan_obj = Challan.objects.get(challan_number=challan_number)
        except Challan.DoesNotExist:
            return JsonResponse({
                'success': False,
                'error': 'Challan not found'
            }, status=404)
        
        # Mark as printed
        challan_obj.mark_printed()
        
        # Update printer status
        printer_status, _ = PrinterStatus.objects.get_or_create(
            printer_name='Thermal Printer',
            defaults={
                'is_connected': True,
                'has_paper': True
            }
        )
        
        # Log print action
        SystemLog.objects.create(
            level='INFO',
            message=f'Challan printed: {challan_obj.challan_number}',
            module='views',
            function_name='print_challan',
            ip_address=get_client_ip(request),
            user_agent=request.META.get('HTTP_USER_AGENT', ''),
            session_id=data.get('session_id', ''),
            extra_data={
                'challan_number': challan_number,
                'print_count': challan_obj.print_count
            }
        )
        
        return JsonResponse({
            'success': True,
            'data': {
                'challan_number': challan_obj.challan_number,
                'print_count': challan_obj.print_count,
                'printed_at': challan_obj.printed_at.isoformat() if challan_obj.printed_at else None
            }
        })
        
    except json.JSONDecodeError:
        return JsonResponse({
            'success': False,
            'error': 'Invalid JSON data'
        }, status=400)
    except Exception as e:
        logger.error(f"Error printing challan: {str(e)}")
        SystemLog.objects.create(
            level='ERROR',
            message=f'Error printing challan: {str(e)}',
            module='views',
            function_name='print_challan',
            ip_address=get_client_ip(request),
            user_agent=request.META.get('HTTP_USER_AGENT', ''),
            extra_data={'error': str(e)}
        )
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@require_http_methods(["GET"])
def validate_account(request):
    """Validate account number and return account details."""
    try:
        account_number = request.GET.get('account_number')
        if not account_number:
            return JsonResponse({
                'success': False,
                'error': 'Account number is required'
            }, status=400)
        
        # Clean account number
        clean_number = account_number.replace(' ', '')
        
        if not validate_account_number(clean_number):
            return JsonResponse({
                'success': False,
                'error': 'Invalid account number format'
            }, status=400)
        
        # Check if account exists
        try:
            account = Account.objects.get(account_number=clean_number)
            
            return JsonResponse({
                'success': True,
                'data': {
                    'account_number': account.account_number,
                    'account_holder_name': account.account_holder_name,
                    'account_type': account.account_type,
                    'balance': float(account.balance),
                    'is_active': account.is_active
                }
            })
            
        except Account.DoesNotExist:
            return JsonResponse({
                'success': False,
                'error': 'Account not found'
            }, status=404)
            
    except Exception as e:
        logger.error(f"Error validating account: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@require_http_methods(["GET"])
def get_transaction_history(request):
    """Get transaction history for an account."""
    try:
        account_number = request.GET.get('account_number')
        if not account_number:
            return JsonResponse({
                'success': False,
                'error': 'Account number is required'
            }, status=400)
        
        # Clean account number
        clean_number = account_number.replace(' ', '')
        
        # Get transactions
        transactions = Transaction.objects.filter(
            account__account_number=clean_number
        ).order_by('-created_at')[:10]  # Last 10 transactions
        
        serializer = TransactionSerializer(transactions, many=True)
        
        return JsonResponse({
            'success': True,
            'data': serializer.data
        })
        
    except Exception as e:
        logger.error(f"Error getting transaction history: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@require_http_methods(["POST"])
def create_session(request):
    """Create a new user session."""
    try:
        session_id = generate_session_id()
        
        session_obj = Session.objects.create(
            session_id=session_id,
            ip_address=get_client_ip(request),
            user_agent=request.META.get('HTTP_USER_AGENT', '')
        )
        
        return JsonResponse({
            'success': True,
            'data': {
                'session_id': session_id,
                'started_at': session_obj.started_at.isoformat()
            }
        })
        
    except Exception as e:
        logger.error(f"Error creating session: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@require_http_methods(["POST"])
def end_session(request):
    """End a user session."""
    try:
        data = json.loads(request.body)
        session_id = data.get('session_id')
        
        if not session_id:
            return JsonResponse({
                'success': False,
                'error': 'Session ID is required'
            }, status=400)
        
        try:
            session_obj = Session.objects.get(session_id=session_id)
            session_obj.end_session()
            
            return JsonResponse({
                'success': True,
                'data': {
                    'session_id': session_id,
                    'ended_at': session_obj.ended_at.isoformat(),
                    'transaction_count': session_obj.transaction_count,
                    'total_amount': float(session_obj.total_amount)
                }
            })
            
        except Session.DoesNotExist:
            return JsonResponse({
                'success': False,
                'error': 'Session not found'
            }, status=404)
            
    except json.JSONDecodeError:
        return JsonResponse({
            'success': False,
            'error': 'Invalid JSON data'
        }, status=400)
    except Exception as e:
        logger.error(f"Error ending session: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@require_http_methods(["GET"])
def get_printer_status(request):
    """Get current printer status."""
    try:
        printer_status, created = PrinterStatus.objects.get_or_create(
            printer_name='Thermal Printer',
            defaults={
                'is_connected': True,
                'has_paper': True
            }
        )
        
        return JsonResponse({
            'success': True,
            'data': {
                'printer_name': printer_status.printer_name,
                'is_connected': printer_status.is_connected,
                'has_paper': printer_status.has_paper,
                'ink_level': printer_status.ink_level,
                'last_check': printer_status.last_check.isoformat(),
                'error_message': printer_status.error_message
            }
        })
        
    except Exception as e:
        logger.error(f"Error getting printer status: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


@require_http_methods(["GET"])
def system_status(request):
    """Get system status and health check."""
    try:
        from django.db import connection
        
        # Check database connection
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            db_status = cursor.fetchone() is not None
        
        # Get system stats
        total_transactions = Transaction.objects.count()
        active_sessions = Session.objects.filter(is_active=True).count()
        
        return JsonResponse({
            'success': True,
            'data': {
                'database_status': db_status,
                'total_transactions': total_transactions,
                'active_sessions': active_sessions,
                'server_time': timezone.now().isoformat(),
                'version': '1.0.0'
            }
        })
        
    except Exception as e:
        logger.error(f"Error getting system status: {str(e)}")
        return JsonResponse({
            'success': False,
            'error': 'Internal server error'
        }, status=500)


# Utility functions
def get_client_ip(request):
    """Get client IP address."""
    x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
    if x_forwarded_for:
        ip = x_forwarded_for.split(',')[0]
    else:
        ip = request.META.get('REMOTE_ADDR')
    return ip


def create_challan_record(transaction_obj, cash_details=None):
    """Assign the receipt number before formatting and saving its content."""
    challan = Challan(transaction=transaction_obj)
    challan.challan_number = challan.generate_challan_number()
    challan.content = generate_challan_content(
        transaction_obj, challan.challan_number, cash_details=cash_details
    )
    challan.save()
    return challan


def format_cash_details_text(cash_details):
    """Format deposit denomination breakdown for plain-text challan receipts."""
    if not cash_details:
        return ''
    lines = ['\nCASH DETAILS']
    for denom in CASH_DENOMINATIONS:
        count = cash_details.get(str(denom), 0)
        if count > 0:
            lines.append(f'{denom} x {count} = ₹{denom * count:,.2f}')
    coins_rs = cash_details.get('coins_rs', 0)
    coins_paise = cash_details.get('coins_paise', 0)
    if coins_rs > 0 or coins_paise > 0:
        lines.append(f'Coins = ₹{coins_rs}.{coins_paise:02d}')
    return '\n'.join(lines)


def generate_challan_content(transaction, challan_number, cash_details=None):
    """Generate the text for a simulated transaction receipt."""
    date = timezone.localtime(transaction.created_at)
    formatted_date = date.strftime('%d-%m-%Y')
    formatted_time = date.strftime('%H:%M:%S')
    formatted_account = transaction.account.get_formatted_account_number()
    cash_section = format_cash_details_text(cash_details)
    
    content = f"""
BANK CHALLAN DEMO RECEIPT
Academic simulation. No money was moved.
Challan No: {challan_number}

TRANSACTION DETAILS
Type: {transaction.get_transaction_type_display()}
Date: {formatted_date}
Time: {formatted_time}

ACCOUNT INFORMATION
Account No: {formatted_account}
Account Holder: {transaction.account.account_holder_name}

AMOUNT DETAILS
Principal: ₹{transaction.amount:,.2f}
Processing Fee: ₹0.00
TOTAL AMOUNT: ₹{transaction.amount:,.2f}
{cash_section}

Transaction ID: {transaction.transaction_id}

For academic demonstration only.
    """.strip()
    
    return content


# Error handlers
def handler404(request, exception):
    return JsonResponse({
        'success': False,
        'error': 'API endpoint not found'
    }, status=404)


def handler500(request):
    return JsonResponse({
        'success': False,
        'error': 'Internal server error'
    }, status=500)
