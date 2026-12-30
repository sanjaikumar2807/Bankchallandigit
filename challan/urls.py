"""
URL configuration for challan application.
"""

from django.urls import path
from . import passbooks, views

urlpatterns = [
    path('passbook/scan/', passbooks.lookup, name='passbook_scan'),
    # Transaction endpoints
    path('transaction/create/', views.create_transaction, name='create_transaction'),
    path('transaction/validate/', views.validate_account, name='validate_account'),
    path('transaction/history/', views.get_transaction_history, name='get_transaction_history'),
    
    # Challan endpoints
    path('challan/scan/<str:barcode_number>/', views.scan_challan, name='scan_challan'),
    path('challan/create/', views.create_challan_api, name='create_challan_api'),
    path('challan/generate/', views.generate_challan, name='generate_challan'),
    path('challan/print/', views.print_challan, name='print_challan'),
    
    # Session endpoints
    path('session/create/', views.create_session, name='create_session'),
    path('session/end/', views.end_session, name='end_session'),
    
    # System endpoints
    path('system/printer/', views.get_printer_status, name='get_printer_status'),
    path('system/status/', views.system_status, name='system_status'),
]
