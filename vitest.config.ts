import { cloudflareTest } from "@cloudflare/vitest-plugin";
import agents from "agents/vite";
import { defineConfig } from "vitest/config";

// Tests run inside the real Workers runtime (workerd), with Durable Objects
// simulated locally. Workers AI has no local simulator, so tests never call
// the LLM and need no Cloudflare login.
export default defineConfig({
  plugins: [
    agents(),
    cloudflareTest({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" }
    })
  ]
});
