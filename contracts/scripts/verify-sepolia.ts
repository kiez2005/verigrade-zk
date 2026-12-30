import { run, network } from "hardhat";
import fs from "node:fs";
import path from "node:path";

async function verifyOne(
  label: string,
  address: string,
  constructorArguments: unknown[] = [],
  contract?: string
) {
  console.log(`\n---> Verifying ${label} at ${address}...`);
  try {
    await run("verify:verify", {
      address,
      constructorArguments,
      ...(contract ? { contract } : {}),
    });
    console.log(`[OK] ${label} verified successfully!`);
    return true;
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("already verified")) {
      console.log(`[OK] ${label} is already verified.`);
      return true;
    }
    console.error(`[WARN] ${label} verification failed: ${msg}`);
    return false;
  }
}

async function main() {
  if (network.name === "hardhat" || network.name === "localhost") {
    throw new Error("Hay chay script nay voi --network sepolia!");
  }

  const deployPath = path.resolve(__dirname, "../../backend/src/contracts/deployment.json");
  if (!fs.existsSync(deployPath)) {
    throw new Error("Khong tim thay deployment.json! Hay chay deploy:sepolia truoc.");
  }

  const dep = JSON.parse(fs.readFileSync(deployPath, "utf8"));
  if (dep.network !== network.name) {
    throw new Error(
      `deployment.json hien dang la mang "${dep.network}", khong phai "${network.name}". Hay deploy len ${network.name} truoc!`
    );
  }

  const a = dep.addresses;
  const accounts = dep.demoAccounts;

  console.log(`=== Auto-Verifying ALL VeriGrade ZK Contracts on ${network.name} Etherscan ===`);

  await verifyOne("InstitutionRegistry", a.InstitutionRegistry, [accounts.ministryAdmin]);
  await verifyOne(
    "EduForwarder (ERC-2771)",
    a.EduForwarder,
    [],
    "contracts/EduForwarder.sol:EduForwarder"
  );
  await verifyOne("Groth16Verifier (ZK-SNARK)", a.Groth16Verifier, []);

  // Verify UUPS Implementation (with trustedForwarder constructor arg) and link Proxy!
  if (a.GradeRegistryImplementation) {
    await verifyOne("GradeRegistryUpgradeable (Implementation)", a.GradeRegistryImplementation, [
      a.EduForwarder,
    ]);
  }
  await verifyOne("GradeRegistry (UUPS Proxy)", a.GradeRegistry, []);

  await verifyOne("AcademicCredentialSBT (ERC-5192)", a.AcademicCredentialSBT, [
    accounts.schoolAdmin,
    a.EduForwarder,
  ]);

  const base = dep.explorerBaseUrl || "https://sepolia.etherscan.io";
  console.log("\n==============================================================");
  console.log("  SEPOLIA ETHERSCAN VERIFIED CONTRACT LINKS (Cho Bao cao):");
  console.log("==============================================================");
  for (const [name, addr] of Object.entries(a)) {
    console.log(`| ${name.padEnd(28)} | ${base}/address/${addr}#code |`);
  }
  console.log("==============================================================\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
