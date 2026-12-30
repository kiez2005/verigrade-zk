import { ethers } from "ethers";
import deployment from "../contracts/deployment.json";
import abis from "../contracts/abis.json";

const defaultRpcByChain =
  (deployment as any).chainId === 11155111
    ? "https://ethereum-sepolia-rpc.publicnode.com"
    : "http://127.0.0.1:8545";

export const RPC_URL =
  (import.meta as any).env?.VITE_RPC_URL || defaultRpcByChain;

/**
 * Zero-MetaMask Read-Only Provider: allows employers, recruiters, and students
 * to verify Merkle proofs, Groth16 ZK-SNARK proofs, and Soulbound NFTs directly
 * from Localhost or Ethereum Sepolia Testnet without installing any wallet extension!
 */
export function getReadOnlyProvider() {
  return new ethers.JsonRpcProvider(RPC_URL, undefined, { cacheTimeout: -1 });
}

export function getReadOnlyContracts() {
  const provider = getReadOnlyProvider();
  return {
    provider,
    deployment,
    institutionRegistry: new ethers.Contract(
      deployment.addresses.InstitutionRegistry,
      (abis as any).InstitutionRegistry,
      provider
    ),
    forwarder: new ethers.Contract(
      deployment.addresses.EduForwarder,
      (abis as any).EduForwarder,
      provider
    ),
    gradeRegistry: new ethers.Contract(
      deployment.addresses.GradeRegistry,
      (abis as any).GradeRegistryUpgradeable,
      provider
    ),
    sbt: new ethers.Contract(
      deployment.addresses.AcademicCredentialSBT,
      (abis as any).AcademicCredentialSBT,
      provider
    ),
    zkVerifier: new ethers.Contract(
      deployment.addresses.Groth16Verifier,
      (abis as any).Groth16Verifier,
      provider
    ),
  };
}

export async function connectMetaMask(): Promise<{
  address: string;
  balanceEth: string;
  chainId: number;
  signer: ethers.Signer;
}> {
  const eth = (window as any).ethereum;
  if (!eth) {
    throw new Error(
      "Không tìm thấy MetaMask trên trình duyệt. Bạn vẫn có thể dùng chế độ Ký EIP-712 Demo (0 ETH)!"
    );
  }

  // Prompt MetaMask to switch to deployment chain (Sepolia 0xaa36a7 or Hardhat 0x7a69)
  const targetChainId = (deployment as any).chainId || 31337;
  const targetHex = "0x" + targetChainId.toString(16);
  try {
    await eth.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: targetHex }],
    });
  } catch (switchErr: any) {
    if (switchErr?.code === 4902 && targetChainId === 11155111) {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: "0xaa36a7",
            chainName: "Ethereum Sepolia Testnet",
            nativeCurrency: { name: "SepoliaETH", symbol: "ETH", decimals: 18 },
            rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
            blockExplorerUrls: ["https://sepolia.etherscan.io"],
          },
        ],
      });
    }
  }

  const provider = new ethers.BrowserProvider(eth);
  await provider.send("eth_requestAccounts", []);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  const balance = await provider.getBalance(address);
  const net = await provider.getNetwork();
  return {
    address,
    balanceEth: Number(ethers.formatEther(balance)).toFixed(4),
    chainId: Number(net.chainId),
    signer,
  };
}

export { deployment, abis };
