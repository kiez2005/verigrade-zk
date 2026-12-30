import { ethers } from "ethers";
import { config, loadAbis, loadDeployment, DeploymentInfo } from "../config";

export class BlockchainService {
  public readonly provider: ethers.JsonRpcProvider;
  public readonly deployment: DeploymentInfo;
  public readonly abis: Record<string, any[]>;

  public readonly ministryWallet: ethers.Wallet;
  public readonly schoolAdminWallet: ethers.Wallet;
  public readonly deanWallet: ethers.Wallet;
  public readonly relayerWallet: ethers.Wallet;

  public readonly institutionRegistry: ethers.Contract;
  public readonly forwarder: ethers.Contract;
  public readonly gradeRegistry: ethers.Contract;
  public readonly sbt: ethers.Contract;
  public readonly zkVerifier: ethers.Contract;

  constructor() {
    this.deployment = loadDeployment();
    this.abis = loadAbis();
    this.provider = new ethers.JsonRpcProvider(config.rpcUrl, undefined, {
      cacheTimeout: -1,
    });

    this.ministryWallet = new ethers.Wallet(config.ministryPrivateKey, this.provider);
    this.schoolAdminWallet = new ethers.Wallet(config.schoolAdminPrivateKey, this.provider);
    this.deanWallet = new ethers.Wallet(config.deanPrivateKey, this.provider);
    this.relayerWallet = new ethers.Wallet(config.relayerPrivateKey, this.provider);

    this.institutionRegistry = new ethers.Contract(
      this.deployment.addresses.InstitutionRegistry,
      this.abis.InstitutionRegistry,
      this.provider
    );
    this.forwarder = new ethers.Contract(
      this.deployment.addresses.EduForwarder,
      this.abis.EduForwarder,
      this.provider
    );
    this.gradeRegistry = new ethers.Contract(
      this.deployment.addresses.GradeRegistry,
      this.abis.GradeRegistryUpgradeable,
      this.provider
    );
    this.sbt = new ethers.Contract(
      this.deployment.addresses.AcademicCredentialSBT,
      this.abis.AcademicCredentialSBT,
      this.provider
    );
    this.zkVerifier = new ethers.Contract(
      this.deployment.addresses.Groth16Verifier,
      this.abis.Groth16Verifier,
      this.provider
    );
  }

  /**
   * Relays a user-signed EIP-712 ERC2771Forwarder request using the university's Relayer wallet.
   * The original signer (Lecturer / Dean) spends 0 ETH!
   */
  async relayForwardRequest(request: {
    from: string;
    to: string;
    value: string | bigint;
    gas: string | bigint;
    deadline: number;
    data: string;
    signature: string;
  }) {
    const formatted = {
      from: request.from,
      to: request.to,
      value: BigInt(request.value),
      gas: BigInt(request.gas),
      deadline: Number(request.deadline),
      data: request.data,
      signature: request.signature,
    };

    // Only allow relaying to our own GradeRegistry or SBT contracts (security whitelist!)
    const allowedTargets = new Set([
      this.deployment.addresses.GradeRegistry.toLowerCase(),
      this.deployment.addresses.AcademicCredentialSBT.toLowerCase(),
    ]);
    if (!allowedTargets.has(formatted.to.toLowerCase())) {
      throw new Error("Target contract not whitelisted by VeriGrade Relayer");
    }

    const isValid: boolean = await this.forwarder.verify(formatted);
    if (!isValid) {
      throw new Error("Invalid EIP-712 signature, expired deadline, or replayed nonce");
    }

    const signerBalanceBefore = await this.provider.getBalance(formatted.from);
    const relayerNonce = await this.provider.getTransactionCount(
      this.relayerWallet.address,
      "pending"
    );
    const tx = await (this.forwarder.connect(this.relayerWallet) as ethers.Contract).execute(
      formatted,
      { nonce: relayerNonce }
    );
    const receipt = await tx.wait();

    return {
      txHash: receipt.hash as string,
      blockNumber: Number(receipt.blockNumber),
      gasUsed: receipt.gasUsed.toString(),
      relayerAddress: this.relayerWallet.address,
      signerAddress: formatted.from,
      signerBalanceEth: ethers.formatEther(signerBalanceBefore),
    };
  }
}

let singleton: BlockchainService | null = null;
export function getBlockchain(): BlockchainService {
  if (!singleton) {
    singleton = new BlockchainService();
  }
  return singleton;
}
