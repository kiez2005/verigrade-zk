import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as snarkjs from "snarkjs";
import { buildPoseidon } from "circomlibjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.resolve(__dirname, "..", "build");

async function main() {
  const poseidon = await buildPoseidon("bn128");
  const gpa = 368n; // 3.68
  const salt = 98765432101234567890123456789n;
  const threshold = 320n; // 3.20

  const commitment = poseidon.F.toString(poseidon([gpa, salt]));

  const wasmPath = path.join(buildDir, "gpa_threshold_js", "gpa_threshold.wasm");
  const zkeyPath = path.join(buildDir, "gpa_threshold_final.zkey");
  const vKey = JSON.parse(fs.readFileSync(path.join(buildDir, "verification_key.json"), "utf8"));

  console.log("Testing valid proof (GPA 3.68 >= 3.20)...");
  const start = Date.now();
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    {
      gpa: gpa.toString(),
      salt: salt.toString(),
      threshold: threshold.toString(),
      commitment,
    },
    wasmPath,
    zkeyPath
  );
  const elapsed = Date.now() - start;
  const ok = await snarkjs.groth16.verify(vKey, publicSignals, proof);
  console.log(`Valid proof verified: ${ok} (${elapsed}ms)`);
  if (!ok) throw new Error("Expected valid proof to pass!");

  console.log("Testing invalid threshold (GPA 3.68 >= 3.80 should fail witness generation)...");
  let failedAsExpected = false;
  try {
    await snarkjs.groth16.fullProve(
      {
        gpa: gpa.toString(),
        salt: salt.toString(),
        threshold: "380",
        commitment,
      },
      wasmPath,
      zkeyPath
    );
  } catch {
    failedAsExpected = true;
  }
  if (!failedAsExpected) throw new Error("Expected GPA 3.68 >= 3.80 to fail!");
  console.log("Invalid proof rejected as expected!");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
