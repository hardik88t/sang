// The Worker's settings for wrangler, from wrangler.example.jsonc: this Sang's
// domain and database, and what copies of films need only when there's a bucket.
export function configFor(example, { domain, d1, bucket = '', copiesGb = '', converterImage = '' }) {
  const c = structuredClone(example);
  c.d1_databases[0].database_id = d1;
  c.routes[0].pattern = domain;
  c.vars.SANG_PUBLIC_URL = `https://${domain}`;
  if (bucket) {
    c.r2_buckets[0].bucket_name = bucket;
    // An image that's in Cloudflare's registry already (converter-image.mjs), or wrangler builds it.
    if (converterImage) c.containers[0].images.converter = { image: converterImage };
    if (copiesGb) c.vars.SANG_COPIES_GB = String(copiesGb);
    return c;
  }
  c.durable_objects.bindings = c.durable_objects.bindings.filter((b) => b.name !== 'COPIER');
  for (const part of ['r2_buckets', 'containers', 'triggers']) delete c[part];
  delete c.vars.SANG_COPIES_GB;
  delete c.vars.SANG_ZIP_GB;
  return c;
}
