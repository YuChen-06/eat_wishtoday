# Admin credential operations

Set `ADMIN_AUTH_SECRET` to an independently generated secret of at least 32 characters in the API service's secret store. Set `BETTER_AUTH_URL` to the exact public HTTPS origin with no path or trailing slash, and point `SCHOOL_ID` and `DATABASE_URL` at the deployed school and database. Admin requires these settings. When using the current Nginx API proxy, pass `ADMIN_AUTH_SECRET` into the API container and configure `TRUSTED_PROXY_IPS` for the actual trusted proxy chain.

After applying existing database migrations, run the built command from a restricted operator shell with `DATABASE_URL` and `SCHOOL_ID` already supplied through the deployment environment. `credential-source` below represents the operator's secret manager command that writes the password to stdout for the pipeline. Keep the command off shell trace, avoid terminal output from the secret source, and store the password in the approved password manager. It must be 16–128 characters and fit on one line.

```sh
credential-source | node /app/apps/api/dist/auth/admin-credential-command.js create OPERATOR_USERNAME
```

With Compose, run the command inside the API container using `docker compose exec -T api node /app/apps/api/dist/auth/admin-credential-command.js ...` as the last part of the pipeline. The operator command requires database access. The username is an argument and the password is read from stdin. `create` provisions a separate Admin identity and a school-wide `catalog_manager` grant in one transaction. Assign individual usernames and give the operator the URL `/admin` for sign-in.

```sh
credential-source | node /app/apps/api/dist/auth/admin-credential-command.js rotate OPERATOR_USERNAME
node /app/apps/api/dist/auth/admin-credential-command.js revoke OPERATOR_USERNAME
```

Use `rotate` for a forgotten or exposed password. It changes the hash and invalidates existing sessions together. Use `revoke` to disable password login and invalidate existing sessions. Use `rotate` to restore a revoked account after authorizing recovery. The account and its audit identity are retained. After rotation or recovery, verify that the old session is rejected and the new credential can open `/admin`.

While `ADMIN_PASSWORD_AUTH_ENABLED` is `true` (the default), password Admin remains a fallback during Cloudflare Access rollout. After Access verification works end to end, set it to `false` to remove `/api/admin-auth/*`. A valid Access JWT then becomes the only way into Admin. Existing password accounts and grants remain the source of an application admin identity; map an Access email to one with `node scripts/grant-access-admin.mjs <email> OPERATOR_USERNAME`. See [authentication](authentication.md).

For an exposed `ADMIN_AUTH_SECRET`, replace it in the service's secret store and restart all API processes with the new value. If session tokens may also have been exposed, use `revoke` and then `rotate` for affected Admin usernames to remove old session records before restoring access.
