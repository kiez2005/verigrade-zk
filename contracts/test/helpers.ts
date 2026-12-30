import { ethers } from "ethers";

export interface GradeLeafInput {
  studentIdHash: string;
  courseKey: string;
  scoreScaled: number;
  salt: string;
}

/**
 * Computes double-hashed leaf matching Solidity's GradeRegistryUpgradeable.computeGradeLeaf:
 * keccak256(bytes.concat(keccak256(abi.encode(studentIdHash, courseKey, scoreScaled, salt))))
 */
export function computeGradeLeaf(input: GradeLeafInput): string {
  const abiCoder = ethers.AbiCoder.defaultAbiCoder();
  const inner = ethers.keccak256(
    abiCoder.encode(
      ["bytes32", "bytes32", "uint16", "bytes32"],
      [input.studentIdHash, input.courseKey, input.scoreScaled, input.salt]
    )
  );
  return ethers.keccak256(inner);
}

function hashPair(a: string, b: string): string {
  return a.toLowerCase() <= b.toLowerCase()
    ? ethers.solidityPackedKeccak256(["bytes32", "bytes32"], [a, b])
    : ethers.solidityPackedKeccak256(["bytes32", "bytes32"], [b, a]);
}

export class SimpleMerkleTree {
  public readonly leaves: string[];
  public readonly layers: string[][];

  constructor(leaves: string[]) {
    if (leaves.length === 0) throw new Error("Empty leaves");
    this.leaves = [...leaves];
    this.layers = [this.leaves];

    let current = this.leaves;
    while (current.length > 1) {
      const next: string[] = [];
      for (let i = 0; i < current.length; i += 2) {
        if (i + 1 < current.length) {
          next.push(hashPair(current[i], current[i + 1]));
        } else {
          next.push(current[i]);
        }
      }
      this.layers.push(next);
      current = next;
    }
  }

  get root(): string {
    return this.layers[this.layers.length - 1][0];
  }

  getProof(leaf: string): string[] {
    let idx = this.leaves.findIndex((l) => l.toLowerCase() === leaf.toLowerCase());
    if (idx === -1) throw new Error("Leaf not found in Merkle tree");

    const proof: string[] = [];
    for (let layerIdx = 0; layerIdx < this.layers.length - 1; layerIdx++) {
      const layer = this.layers[layerIdx];
      const pairIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
      if (pairIdx < layer.length) {
        proof.push(layer[pairIdx]);
      }
      idx = Math.floor(idx / 2);
    }
    return proof;
  }
}

export interface ForwardRequestData {
  from: string;
  to: string;
  value: bigint;
  gas: bigint;
  deadline: number;
  data: string;
  signature: string;
}

/**
 * Signs an OpenZeppelin v5 ERC2771Forwarder EIP-712 ForwardRequest.
 * Signer needs 0 ETH!
 */
export async function signForwardRequest(params: {
  signer: ethers.Signer;
  forwarderAddress: string;
  chainId: bigint;
  to: string;
  data: string;
  nonce: bigint;
  gas?: bigint;
  value?: bigint;
  deadline?: number;
}): Promise<ForwardRequestData> {
  const from = await params.signer.getAddress();
  const value = params.value ?? 0n;
  const gas = params.gas ?? 500_000n;
  const deadline = params.deadline ?? Math.floor(Date.now() / 1000) + 3600;

  const domain = {
    name: "VeriGradeForwarder",
    version: "1",
    chainId: params.chainId,
    verifyingContract: params.forwarderAddress,
  };

  const types = {
    ForwardRequest: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
      { name: "gas", type: "uint256" },
      { name: "nonce", type: "uint256" },
      { name: "deadline", type: "uint48" },
      { name: "data", type: "bytes" },
    ],
  };

  const message = {
    from,
    to: params.to,
    value,
    gas,
    nonce: params.nonce,
    deadline,
    data: params.data,
  };

  const signature = await params.signer.signTypedData(domain, types, message);

  return {
    from,
    to: params.to,
    value,
    gas,
    deadline,
    data: params.data,
    signature,
  };
}
