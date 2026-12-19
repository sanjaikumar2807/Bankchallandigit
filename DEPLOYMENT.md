# Render deployment

Use the [local setup](README.md#run-locally) for the assessed demo. The Render site is an optional hosted copy of the academic prototype. Use synthetic data only.

The repository's [Render configuration](render.yaml) defines a Python web service. [build.sh](build.sh) installs the requirements, collects static files, and applies Django migrations. The service starts Gunicorn with `bank_challan.wsgi:application` bound to `$PORT`. The build and start commands also apply when configuring a service directly in the dashboard. See the [official Django deployment guide](https://render.com/docs/deploy-django).

Set `DEBUG=False`, a private `SECRET_KEY`, and `ALLOWED_HOSTS` for the service hostname. If you need persistent demo data, use a managed PostgreSQL database and set `DATABASE_URL` in Render. A local SQLite file on Render's default filesystem can be lost on restart or deploy. See [Render's filesystem documentation](https://render.com/docs/disks). The seed command is restricted to local SQLite with `DEBUG=True`.

After a deploy, run the smoke tests from the repository root.

```powershell
$env:LIVE_BASE_URL = 'https://bankchallandigit.onrender.com/'
python -m unittest discover -s tests -p live_smoke.py -v
```

The MySQL SQL file and older Docker, Nginx, Railway and Netlify files are legacy examples. The supported submission paths are local Django with SQLite and the Render configuration above.
