import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as snarkjs from "snarkjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const zkRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(zkRoot, "..");
const buildDir = path.join(zkRoot, "build");
const circuitPath = path.join(zkRoot, "circuits", "gpa_threshold.circom");
const circomBin = path.join(zkRoot, "bin", process.platform === "win32" ? "circom.exe" : "circom");

const contractsVerifierOut = path.join(repoRoot, "contracts", "contracts", "Groth16Verifier.sol");
const frontendZkDir = path.join(repoRoot, "frontend", "public", "zk");

fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(frontendZkDir, { recursive: true });

async function main() {
  console.log("=== [1/5] Compiling Circom circuit: gpa_threshold.circom ===");
  execFileSync(
    circomBin,
    [circuitPath, "--r1cs", "--wasm", "--sym", "-o", buildDir],
    { stdio: "inherit" }
  );

  const r1csPath = path.join(buildDir, "gpa_threshold.r1cs");
  const ptau0 = path.join(buildDir, "pot12_0000.ptau");
  const ptau1 = path.join(buildDir, "pot12_0001.ptau");
  const ptauFinal = path.join(buildDir, "pot12_final.ptau");
  const zkey0 = path.join(buildDir, "gpa_threshold_0000.zkey");
  const zkeyFinal = path.join(buildDir, "gpa_threshold_final.zkey");
  const vkeyPath = path.join(buildDir, "verification_key.json");

  console.log("=== [2/5] Running Powers of Tau Ceremony (bn128, power 12) ===");
  if (!fs.existsSync(ptauFinal)) {
    const curve = await snarkjs.curves.getCurveFromName("bn128");
    await snarkjs.powersOfTau.newAccumulator(curve, 12, ptau0);
    await snarkjs.powersOfTau.contribute(
      ptau0,
      ptau1,
      "VeriGrade-ZK-Phase1-Contribution",
      "verigrade-academic-zk-entropy-2026-phase1"
    );
    await snarkjs.powersOfTau.preparePhase2(ptau1, ptauFinal);
  } else {
    console.log("Reusing existing pot12_final.ptau");
  }

  console.log("=== [3/5] Groth16 Phase 2 Setup & zKey Contribution ===");
  await snarkjs.zKey.newZKey(r1csPath, ptauFinal, zkey0);
  await snarkjs.zKey.contribute(
    zkey0,
    zkeyFinal,
    "VeriGrade-ZK-Phase2-Contribution",
    "verigrade-academic-zk-entropy-2026-phase2"
  );

  const vKey = await snarkjs.zKey.exportVerificationKey(zkeyFinal);
  fs.writeFileSync(vkeyPath, JSON.stringify(vKey, null, 2));

  console.log("=== [4/5] Exporting Solidity Groth16Verifier.sol ===");
  const templates = {
    groth16: fs.readFileSync(
      path.join(zkRoot, "node_modules", "snarkjs", "templates", "verifier_groth16_bn128.sol.ejs"),
      "utf8"
    ),
  };
  let verifierSol = await snarkjs.zKey.exportSolidityVerifier(zkeyFinal, templates);
  // Ensure clean SPDX header and Solidity ^0.8.24 compatibility
  if (!verifierSol.includes("SPDX-License-Identifier")) {
    verifierSol = "// SPDX-License-Identifier: GPL-3.0\n" + verifierSol;
  }
  fs.mkdirSync(path.dirname(contractsVerifierOut), { recursive: true });
  fs.writeFileSync(contractsVerifierOut, verifierSol);
  console.log("Wrote:", contractsVerifierOut);

  console.log("=== [5/5] Copying WASM, zKey & browser snarkjs to frontend/public/zk ===");
  const wasmSrc = path.join(buildDir, "gpa_threshold_js", "gpa_threshold.wasm");
  fs.copyFileSync(wasmSrc, path.join(frontendZkDir, "gpa_threshold.wasm"));
  fs.copyFileSync(zkeyFinal, path.join(frontendZkDir, "gpa_threshold_final.zkey"));
  fs.copyFileSync(vkeyPath, path.join(frontendZkDir, "verification_key.json"));

  const snarkjsBrowserBundle = path.join(zkRoot, "node_modules", "snarkjs", "build", "snarkjs.min.js");
  if (fs.existsSync(snarkjsBrowserBundle)) {
    fs.copyFileSync(snarkjsBrowserBundle, path.join(frontendZkDir, "snarkjs.min.js"));
  }

  console.log("ZK Circuit build complete!");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
