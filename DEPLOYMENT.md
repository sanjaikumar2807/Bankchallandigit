# Render deployment

The [live site](https://bankchallandigit.onrender.com/) is the hosted academic prototype. The [local setup](README.md#run-locally) uses a separate laptop database. Use synthetic data in both copies.

The existing `Bankchallandigit` service uses [Dockerfile](Dockerfile). It installs the PostgreSQL driver, collects static files at build time, and runs `python manage.py migrate` before starting Gunicorn. The repository's [Render configuration](render.yaml) is for deploying a separate Python web service.

## Connect the live database

1. In the Render dashboard, check the web service's region. Use a Render PostgreSQL database in the same workspace and region. If the service already has a working PostgreSQL connection, keep that database to retain its records. [Render PostgreSQL setup](https://render.com/docs/postgresql-creating-connecting)
2. Copy the database's **Internal Database URL**. In **Bankchallandigit → Environment**, set `DATABASE_URL` to that URL and set `CHALLAN_REQUIRE_POSTGRES` to `1`. Keep the connection URL in Render's environment settings. The flag stops startup if a PostgreSQL URL is absent. [Render environment variables](https://render.com/docs/configure-environment-variables)
3. Set `DEBUG=False`, use a private `SECRET_KEY`, and include `bankchallandigit.onrender.com` and `localhost` in `ALLOWED_HOSTS` for the public URL and container health check. Deploy the latest commit and check that migrations and Gunicorn startup succeed in **Logs**.
4. Submit a sample deposit and withdrawal on the public site. Record the two challan references and look them up again after refreshing the site. For database verification, query `public.transactions` and `public.challans` in the deployed PostgreSQL instance using the receipt references.

Export any SQLite records you need before replacing an existing SQLite database. A local SQLite file on a Render Free web service can be lost on restart, spin-down, or deploy. A Free Render PostgreSQL database expires 30 days after creation. [Render Free limits](https://render.com/docs/free)

After a deploy, run the smoke tests from the repository root.

```powershell
$env:LIVE_BASE_URL = 'https://bankchallandigit.onrender.com/'
python -m unittest discover -s tests -p live_smoke.py -v
```

The MySQL SQL file and older Nginx, Railway and Netlify files are legacy examples. Use the [local laptop setup](README.md#run-locally) for this submission. The existing hosted environment is separate.
