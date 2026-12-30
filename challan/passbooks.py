import json
import os
import re
from pathlib import Path

from django.http import Http404, JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST

from .local_history import passbook_enabled


@never_cache
@require_POST
@csrf_protect
def lookup(request):
    if not passbook_enabled(request):
        raise Http404
    code = request.POST.get('code', '')
    if not re.fullmatch(r'IOB[0-9]{15}', code):
        return JsonResponse({}, status=404)
    try:
        path = Path(os.environ['LOCALAPPDATA']) / 'BankChallan' / 'passbooks.local.json'
        records = json.loads(path.read_text(encoding='utf-8'))
    except (KeyError, OSError, ValueError):
        return JsonResponse({}, status=503)
    name = records.get(code) if isinstance(records, dict) else None
    if not isinstance(name, str) or not name.strip():
        return JsonResponse({}, status=404)
    return JsonResponse({'account_number': code[3:], 'account_holder_name': name})
