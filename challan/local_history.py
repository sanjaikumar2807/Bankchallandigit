"""Read-only transaction history for the laptop prototype."""

from urllib.parse import urlsplit

from django.conf import settings
from django.http import Http404
from django.shortcuts import render
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe
from django.views.generic import TemplateView

from .models import Transaction


HISTORY_LIMIT = 50
LOOPBACK_ADDRESSES = {'127.0.0.1', '::1'}
LOCAL_HOSTS = LOOPBACK_ADDRESSES | {'localhost'}


def local_request(request):
    if request.META.get('REMOTE_ADDR') not in LOOPBACK_ADDRESSES:
        return False
    return urlsplit(f'//{request.get_host()}').hostname in LOCAL_HOSTS


def local_history_enabled(request):
    return settings.LOCAL_TRANSACTION_HISTORY and local_request(request)


def passbook_enabled(request):
    return (settings.DEBUG or settings.LOCAL_TRANSACTION_HISTORY) and local_request(request)


class HomeView(TemplateView):
    template_name = 'index.html'

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['show_local_transaction_history'] = local_history_enabled(self.request)
        context['show_passbook'] = passbook_enabled(self.request)
        return context


def _render_history(request, template_name):
    if not local_history_enabled(request):
        raise Http404

    transactions = (
        Transaction.objects.filter(status='completed', challan__isnull=False)
        .select_related('account', 'challan')
        .order_by('-created_at', '-transaction_id')[:HISTORY_LIMIT]
    )
    return render(request, template_name, {'transactions': transactions, 'history_limit': HISTORY_LIMIT})


@never_cache
@require_safe
def transaction_history(request):
    return _render_history(request, 'local_transaction_history.html')


@never_cache
@require_safe
def transaction_history_rows(request):
    return _render_history(request, 'local_transaction_history_rows.html')
