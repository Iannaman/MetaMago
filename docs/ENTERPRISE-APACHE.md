# Enterprise staging on Apache 2.4

Use a dedicated HTTPS origin, with a trusted TLS certificate and no Community deployment on that origin. The following is an example inside an existing TLS VirtualHost, not a complete TLS configuration. Adjust the filesystem path and validate with apachectl configtest. Enable mod_headers and mod_mime.

```apache
DocumentRoot "/srv/metamago-enterprise"
<Directory "/srv/metamago-enterprise">
    Options -Indexes
    AllowOverride None
    Require all granted
    DirectoryIndex index.html
    Header always set X-Content-Type-Options "nosniff"
    Header always set Referrer-Policy "no-referrer"
    Header always set X-Frame-Options "DENY"
    <Files "autorizzazioni.json">
        ForceType application/json
        Header always set Cache-Control "no-store, max-age=0"
    </Files>
</Directory>
```

Build with node Office/build.mjs --enterprise /secure/config.json. Copy only dist/enterprise output. Publish the signed autorizzazioni.json from the Admin Manager beside index.html using an atomic replacement on the same filesystem. Never publish private key vaults, configuration source files, admin tools, or personal documents. Keep the registry renewed before its seven-day expiry. The server must not redirect the registry request or return an HTML login page.

The staging client fetches the registry over HTTPS, without credentials or token in the URL, rejects redirects, bounds response size to 1.5 MB and uses a ten-second abort timeout. Invalid or unavailable registries deny authorization. The current staging screen does not expose document operations. PWA cache exclusion and actual feature gates are subsequent steps.

This is administrative client-side control, not authentication. Anyone with access to the origin can retrieve the registry; hashes are pseudonymous. Use server-side access control for confidential resources. The Apache example has not been tested on the target server.
