import { ethers, network } from "hardhat";
import * as dotenv from "dotenv";

dotenv.config();

async function main() {
  console.log(`\n=== VeriGrade ZK — Pre-Flight Check (${network.name}) ===`);

  const rpcUrl = process.env.SEPOLIA_RPC_URL;
  const deployerPk = process.env.DEPLOYER_PRIVATE_KEY;
  const etherscanKey = process.env.ETHERSCAN_API_KEY;

  if (!rpcUrl) throw new Error("Thieu SEPOLIA_RPC_URL trong contracts/.env");
  if (!deployerPk) throw new Error("Thieu DEPLOYER_PRIVATE_KEY trong contracts/.env");

  const net = await ethers.provider.getNetwork();
  console.log(`Chain ID         : ${net.chainId} ${net.chainId === 11155111n ? "(Sepolia OK)" : "(CANH BAO: khong phai Sepolia!)"}`);
  console.log(`Block hien tai   : #${await ethers.provider.getBlockNumber()}`);

  const [deployer] = await ethers.getSigners();
  const bal = await ethers.provider.getBalance(deployer.address);
  const balEth = Number(ethers.formatEther(bal));

  console.log(`Deployer Wallet  : ${deployer.address}`);
  console.log(`So du Sepolia    : ${balEth.toFixed(5)} ETH`);

  if (balEth < 0.025) {
    console.log(
      "\n[CANH BAO] So du hien tai thap hon 0.025 Sepolia ETH. Ban nen xin them ETH tu faucet (Google Cloud / Alchemy / PoW Faucet) truoc khi deploy!"
    );
  } else {
    console.log("[OK] So du du de deploy toan bo 5 Smart Contracts + seed du lieu demo!");
  }

  const deanPk =
    process.env.DEAN_PRIVATE_KEY ||
    ethers.keccak256(ethers.toUtf8Bytes(`${deployerPk}:verigrade-dean`));
  const deanWallet = new ethers.Wallet(deanPk, ethers.provider);
  const deanBal = Number(ethers.formatEther(await ethers.provider.getBalance(deanWallet.address)));
  console.log(`Dean Wallet      : ${deanWallet.address} (${deanBal.toFixed(5)} ETH)`);
  console.log(
    `Etherscan API Key: ${etherscanKey ? "Da cau hinh (OK)" : "CHUA CAU HINH (Can de verify source code)"}`
  );
  console.log("\nPre-flight check hoan tat!\n");
}

main().catch((err) => {
  console.error("\n[LOI PRE-FLIGHT]:", err.message);
  process.exit(1);
});
