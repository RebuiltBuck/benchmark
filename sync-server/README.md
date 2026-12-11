# Meals mailbox

Netlify function (project `benchmark-meals-sync`) that moves meals from the glasses app to Benchmark.
The glasses app POSTs logged meals to `/api/meals`; Benchmark GETs them when it opens, saves them, then POSTs their ids to `/api/meals/ack` to clear them.
Every request needs `Authorization: Bearer <SYNC_KEY>`; the key is a Netlify environment variable, never in this repo.
