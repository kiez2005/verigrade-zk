import { ethers } from "ethers";

export const FORWARD_REQUEST_TYPES = {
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

export interface ForwardSignInput {
  eip712Domain: {
    name: string;
    version: string;
    chainId: number;
    verifyingContract: string;
  };
  forwardRequestParams: {
    from: string;
    to: string;
    value: string;
    gas: string;
    nonce: string;
    deadline: number;
    data: string;
  };
}

/**
 * Signs an authentic EIP-712 ERC2771Forwarder meta-transaction off-chain.
 * Supports either MetaMask browser signer OR the 0-ETH demo lecturer private key.
 */
export async function signGaslessForwardRequest(
  input: ForwardSignInput,
  options: { mode: "demo-zero-eth"; privateKey: string } | { mode: "metamask"; signer: ethers.Signer }
) {
  const message = {
    from: input.forwardRequestParams.from,
    to: input.forwardRequestParams.to,
    value: BigInt(input.forwardRequestParams.value),
    gas: BigInt(input.forwardRequestParams.gas),
    nonce: BigInt(input.forwardRequestParams.nonce),
    deadline: input.forwardRequestParams.deadline,
    data: input.forwardRequestParams.data,
  };

  let signature: string;
  if (options.mode === "demo-zero-eth") {
    const wallet = new ethers.Wallet(options.privateKey);
    signature = await wallet.signTypedData(input.eip712Domain, FORWARD_REQUEST_TYPES, message);
  } else {
    signature = await options.signer.signTypedData(
      input.eip712Domain,
      FORWARD_REQUEST_TYPES,
      message
    );
  }

  return {
    from: input.forwardRequestParams.from,
    to: input.forwardRequestParams.to,
    value: input.forwardRequestParams.value,
    gas: input.forwardRequestParams.gas,
    deadline: input.forwardRequestParams.deadline,
    data: input.forwardRequestParams.data,
    signature,
  };
}
