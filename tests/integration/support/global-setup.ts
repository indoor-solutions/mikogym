import { parseIntegrationEnv } from "./env";

/**
 * Integration suites never skip (ADR 0007): without DATABASE_URL the run fails here, loudly, naming the variable.
 */
export default function setup(): void {
  parseIntegrationEnv(process.env);
}
