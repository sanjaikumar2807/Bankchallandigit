"""
URL configuration for bank_challan project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/4.2/topics/http/urls/
"""
from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static

from challan import local_history

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', include('challan.urls')),
    path('local/transactions/', local_history.transaction_history, name='local_transaction_history'),
    path('local/transactions/rows/', local_history.transaction_history_rows, name='local_transaction_history_rows'),
    path('', local_history.HomeView.as_view(), name='home'),
]

# Serve static files during development
if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
