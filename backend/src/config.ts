import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { ethers } from "ethers";

dotenv.config();

export interface DeploymentInfo {
  network: string;
  chainId: number;
  deployBlockNumber?: number;
  explorerBaseUrl?: string;
  deployedAt: string;
  addresses: {
    InstitutionRegistry: string;
    EduForwarder: string;
    Groth16Verifier: string;
    GradeRegistry: string;
    GradeRegistryImplementation?: string;
    AcademicCredentialSBT: string;
  };
  institutions: Record<string, string>;
  demoAccounts: {
    ministryAdmin: string;
    schoolAdmin: string;
    dean: string;
    relayer: string;
    gaslessLecturer: string;
    gaslessLecturerPrivateKey: string;
    student1: string;
    student2: string;
  };
}

const contractsDir = path.resolve(__dirname, "contracts");

export function loadDeployment(): DeploymentInfo {
  const filePath = path.join(contractsDir, "deployment.json");
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Missing ${filePath}. Run "npm run contracts:deploy:local" or "npm run sepolia:deploy" first!`
    );
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function loadAbis(): Record<string, any[]> {
  const filePath = path.join(contractsDir, "abis.json");
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Missing ${filePath}. Run "npm run contracts:deploy:local" or "npm run sepolia:deploy" first!`
    );
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

// On Sepolia, a single DEPLOYER_PRIVATE_KEY can cleanly drive Ministry, SchoolAdmin, Relayer,
// and deterministically derive the separate Dean signer matching deploy.ts!
const liveDeployerPk = process.env.DEPLOYER_PRIVATE_KEY || "";
const derivedDeanPk = liveDeployerPk
  ? ethers.keccak256(ethers.toUtf8Bytes(`${liveDeployerPk}:verigrade-dean`))
  : "";

export const config = {
  port: Number(process.env.PORT || 4000),
  rpcUrl: process.env.RPC_URL || "http://127.0.0.1:8545",
  ministryPrivateKey:
    process.env.MINISTRY_PRIVATE_KEY ||
    liveDeployerPk ||
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  schoolAdminPrivateKey:
    process.env.SCHOOL_ADMIN_PRIVATE_KEY ||
    liveDeployerPk ||
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  deanPrivateKey:
    process.env.DEAN_PRIVATE_KEY ||
    derivedDeanPk ||
    "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  relayerPrivateKey:
    process.env.RELAYER_PRIVATE_KEY ||
    liveDeployerPk ||
    "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  pinataJwt: process.env.PINATA_JWT || "",
  etherscanApiKey: process.env.ETHERSCAN_API_KEY || "",
  dataDir: path.resolve(__dirname, "../data"),
};
