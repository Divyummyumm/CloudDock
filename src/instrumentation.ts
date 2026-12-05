import { productionEnvProblems } from "@/lib/env-core.mjs";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === "phase-production-build") return;
  const problems = productionEnvProblems(process.env);
  // Problems name variables only; values are never printed.
  if (problems.length) throw new Error(`Refusing to start: ${problems.join("; ")}`);
}
