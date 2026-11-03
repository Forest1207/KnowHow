declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
declare namespace Cloudflare { interface Env { PKM_PROVIDER_ENCRYPTION_KEY?: string; } }

declare namespace Cloudflare { interface Env { BETTER_AUTH_SECRET?: string; } }
