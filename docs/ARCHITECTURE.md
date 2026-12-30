# Tài liệu Kiến trúc & Bảo vệ Đồ án — VeriGrade ZK

Tài liệu này tổng hợp sơ đồ kiến trúc, sơ đồ tuần tự (Sequence Diagrams), phân tích bảo mật theo chuẩn **OWASP Smart Contract Top 10**, và bộ câu hỏi phản biện để bạn đưa thẳng vào Báo cáo cuối kỳ & Slide thuyết trình.

---

## 1. Kiến trúc tổng thể hệ thống (Hybrid On-Chain / Off-Chain + ZK)

```mermaid
flowchart TB
    subgraph Client["Web DApp Frontend (React + Vite + ethers v6 + WASM SnarkJS)"]
        P1["Portal Bộ GD&ĐT / Quản trị / Trưởng khoa"]
        P2["Portal Giảng viên (0 ETH EIP-712 Signer)"]
        P3["Portal Sinh viên (Selective Redact + Browser ZK Prover)"]
        P4["Public Verifier (0 MetaMask • Drag&Drop JSON/PDF • DNS-TXT)"]
    end

    subgraph OffChain["Off-Chain Privacy & Relayer Layer"]
        BE["Backend Express + ERC-2771 Relayer (Gas Sponsor)"]
        DB["Privacy SQLite DB (PII, Salted Leaves, Share Links)"]
        IPFS["IPFS / Pinata (Manifests, Appeal Evidence, SBT Metadata)"]
        DNS["Cloudflare DNS-over-HTTPS (TXT Issuer Proof)"]
    end

    subgraph OnChain["Ethereum EVM Blockchain (Localhost / Sepolia Testnet)"]
        IR["InstitutionRegistry.sol (Đa trường + Domain DID)"]
        FW["EduForwarder.sol (ERC-2771 EIP-712 Forwarder)"]
        GR["GradeRegistryUpgradeable.sol (UUPS Proxy v1.0.0)"]
        ZK["Groth16Verifier.sol (BN254 Pairing Verifier)"]
        SBT["AcademicCredentialSBT.sol (ERC-5192 + Bitmap)"]
    end

    P2 -- "Chữ ký EIP-712 (0 ETH)" --> BE
    BE -- "Relayer trả Gas: execute()" --> FW
    FW -- "_msgSender() = Lecturer" --> GR
    P1 --> BE
    BE --> IR
    BE --> GR
    BE --> SBT
    BE --> DB
    BE --> IPFS
    P3 -- "WASM fullProve (GPA bí mật ở máy SV)" --> P3
    P4 -- "Read-only RPC (0 Gas, 0 MetaMask)" --> GR
    P4 -- "Read-only RPC" --> IR
    P4 -- "Read-only RPC" --> SBT
    P4 -- "Check Domain TXT" --> DNS
    GR --> ZK
    GR --> IR
```

---

## 2. Luồng Nhập điểm Không tốn Gas (EIP-712 + ERC-2771 + Merkle Tree)

```mermaid
sequenceDiagram
    actor L as Giảng viên (Ví 0 ETH)
    participant FE as Frontend DApp
    participant BE as Backend & Relayer
    participant IPFS as IPFS (Pinata)
    participant FW as EduForwarder (ERC-2771)
    participant GR as GradeRegistry (UUPS Proxy)

    L->>FE: Upload CSV điểm lớp học phần (VD: 100 SV)
    FE->>BE: POST /api/lecturer/prepare-anchor
    BE->>BE: Băm kép từng lá + salt -> Xây Merkle Tree -> merkleRoot
    BE->>IPFS: Pin manifest JSON (không chứa PII) -> ipfsCid
    BE-->>FE: Trả merkleRoot, calldata, nonce, EIP-712 domain
    FE->>L: Yêu cầu ký EIP-712 ForwardRequest (0 ETH)
    L-->>FE: Chữ ký số EIP-712 (signature)
    FE->>BE: POST /api/relayer/forward (request + signature)
    BE->>FW: verify(request) -> Hợp lệ!
    BE->>FW: Relayer trả Gas gọi execute(request)
    FW->>GR: Chuyển tiếp anchorCourseGrades(..., merkleRoot) kèm địa chỉ Lecturer
    GR-->>GR: Lưu merkleRoot (O(1) Gas), emit GradesAnchored
    GR-->>BE: TX Receipt (Ví Giảng viên vẫn còn 0.0000 ETH)
```

---

## 3. Luồng Phúc khảo Đa cấp Chống Thông đồng (Multi-Approval Appeal)

```mermaid
sequenceDiagram
    actor L as Giảng viên (0 ETH)
    actor D as Trưởng khoa (DEAN_ROLE)
    actor A as Phòng Đào tạo (SCHOOL_ADMIN_ROLE)
    participant GR as GradeRegistryUpgradeable

    Note over GR: Môn học đã khóa (locked = true) -> Chặn mọi hàm sửa trực tiếp
    L->>GR: Bước 1: proposeGradeAppeal (Gasless EIP-712) + minh chứng IPFS
    Note over GR: Trạng thái = Pending
    D->>GR: Bước 2: approveAppealByDean(appealId)
    Note over GR: Kiểm tra dean != proposer (Anti-collusion)<br/>Trạng thái = DeanApproved
    A->>GR: Bước 3: approveAppealByAdmin(appealId)
    Note over GR: Kiểm tra admin != proposer && admin != dean<br/>Cập nhật merkleRoot, version++, emit GradeAppealExecuted
```

---

## 4. Luồng Chứng minh Ngưỡng GPA bằng Zero-Knowledge Proof (Groth16)

```mermaid
sequenceDiagram
    actor S as Sinh viên (GPA thật 3.68, bí mật)
    participant WASM as Browser Circom WASM Prover
    actor E as Nhà tuyển dụng (0 MetaMask)
    participant GR as GradeRegistryUpgradeable
    participant V as Groth16Verifier.sol

    Note over GR: Trường đã neo Poseidon(368, salt) = commitment on-chain
    S->>WASM: Private(gpa=368, salt) + Public(threshold=320, commitment)
    WASM->>WASM: Kiểm tra Num2Bits(9), gpa<=400, gpa>=320, Poseidon==commitment
    WASM-->>S: Sinh Groth16 Proof (pA, pB, pC) trong ~500ms
    S->>E: Gửi gói ZK Proof JSON (KHÔNG chứa gpa & salt)
    E->>GR: verifyGpaThresholdZK(instId, studentHash, 320, pA, pB, pC)
    GR->>GR: Đọc commitment chính chủ từ storage on-chain
    GR->>V: verifyProof(pA, pB, pC, [320, commitment])
    V-->>E: true (Xác nhận GPA >= 3.20 mà không biết điểm thật!)
```

---

## 5. Phân tích Bảo mật (OWASP Smart Contract Top 10 Checklist)

| Hạng mục bảo mật | Nguy cơ tiềm ẩn | Biện pháp phòng thủ đã cài đặt trong VeriGrade ZK |
| :--- | :--- | :--- |
| **SC01 — Access Control** | Sinh viên hoặc kẻ lạ tự gọi hàm nhập điểm / duyệt phúc khảo / nâng cấp contract. | OpenZeppelin `AccessControlUpgradeable` tách biệt 4 role (`MINISTRY`, `SCHOOL_ADMIN`, `DEAN`, `LECTURER`), cộng thêm kiểm tra anti-collusion `sender != proposer && sender != deanApprover`. |
| **SC02 — Signature Replay & Malleability** | Kẻ tấn công lấy lại chữ ký EIP-712 của giảng viên gửi lại lần 2 để ghi đè điểm. | OpenZeppelin v5 `ERC2771Forwarder` tích hợp **per-signer sequential nonce**, **EIP-712 domain separator** gắn chặt `chainId` + `verifyingContract`, và **deadline expiry**. |
| **SC03 — Second-Preimage Merkle Attack** | Kẻ tấn công ghép 2 node trung gian dài 64 byte làm thành 1 lá giả trong cây Merkle. | Áp dụng chuẩn **Double-Hash Leaf** (`keccak256(bytes.concat(keccak256(abi.encode(...))))`) giống OpenZeppelin `StandardMerkleTree`. |
| **SC04 — ZK Prime-Field Wrap-Around** | Kẻ tấn công truyền giá trị `gpa` lớn gần bậc trường nguyên tố BN254 để qua mặt bộ so sánh `GreaterEqThan`. | Ép chặt đầu vào bằng `Num2Bits(9)` (0..511) và `LessEqThan(10)` (`<= 400`) cho cả `gpa` và `threshold` trong mạch `gpa_threshold.circom`. |
| **SC05 — Issuer Spoofing** | Kẻ gian tự deploy một Smart Contract giả mạo tên trường đại học để cấp bảng điểm ảo. | Xác thực 2 tầng: **On-chain `InstitutionRegistry`** (Bộ GD&ĐT phê duyệt) + **DNS-TXT Domain Verification** chuẩn OpenCerts. |
| **SC06 — Proxy Storage Collision & Uninitialized Impl** | Kẻ tấn công chiếm quyền implementation contract của UUPS Proxy hoặc nâng cấp làm hỏng dữ liệu cũ. | Gọi `_disableInitializers()` trong constructor, bảo vệ `_authorizeUpgrade` bằng `DEFAULT_ADMIN_ROLE`, dự phòng `uint256[40] private __gap`, và có bài test `UUPSUpgrade.test.ts` kiểm chứng. |
| **SC07 — PII / GDPR Privacy Leak** | Đưa họ tên, MSSV, bảng điểm công khai lên public blockchain không thể xóa. | **Zero PII on-chain**: chỉ lưu `keccak256(studentId)`, `merkleRoot` (lá có salt ngẫu nhiên 256-bit), và `Poseidon(gpa, salt)`. |

---

## 6. Bộ 10 Câu hỏi Phản biện Thường gặp & Cách trả lời Đạt điểm 10

1. **Tại sao lưu Merkle Root lại tiết kiệm 98.29% Gas nhưng vẫn xác thực được từng môn riêng lẻ?**
   → Vì mỗi điểm môn học của sinh viên là một lá được băm kép kèm `salt` ngẫu nhiên. Trên blockchain chỉ tốn 1 storage slot lưu `merkleRoot` (độ phức tạp O(1) thay vì O(N)). Khi xác thực 1 môn bất kỳ, sinh viên chỉ cần gửi `O(log N)` mã băm anh em (`merkleProof`) để Smart Contract tính ngược lên khớp với `merkleRoot`.
2. **Tại sao phải dùng hàm băm Poseidon trong mạch ZK thay vì Keccak256 / SHA-256?**
   → `Keccak256`/`SHA-256` sử dụng nhiều phép toán bitwise nên cần hàng chục nghìn ràng buộc R1CS (rất chậm trên trình duyệt). **Poseidon** là hàm băm thân thiện với ZK (ZK-friendly algebraic hash) nên chỉ tốn ~240 ràng buộc, giúp sinh Groth16 proof trên trình duyệt chỉ mất ~0.5 giây!
3. **Nếu Relayer của trường bị tấn công hoặc gian lận, Relayer có thể tự sửa điểm giảng viên đã ký không?**
   → **Tuyệt đối không!** Mọi tham số (kể cả `merkleRoot` và `courseKey`) đều nằm trong `data` đã được Giảng viên ký bằng khóa riêng theo chuẩn EIP-712. Nếu Relayer sửa dù chỉ 1 bit, hàm `verify()` trong `EduForwarder` sẽ lập tức từ chối chữ ký.
4. **Nếu server Backend của trường bị sập hoặc trường ngừng hoạt động sau 10 năm thì sao?**
   → Sinh viên đã tải về file `.edugrade.json` chuẩn W3C VC 2.0 (hoặc link IPFS). Nhà tuyển dụng chỉ cần kéo-thả file đó vào trang Public Verifier, trang này gọi thẳng tới **Public RPC của Ethereum** để kiểm tra Merkle Proof, trạng thái Bitmap và ZK Proof mà **không cần Backend của trường hoạt động**.
5. **Sinh viên làm mất ví MetaMask thì chứng chỉ Soulbound (không thể chuyển nhượng) có bị mất vĩnh viễn không?**
   → Không. Hợp đồng `AcademicCredentialSBT` thiết kế sẵn hàm `reissueCredential(oldTokenId, newWallet)` dành cho Phòng Đào tạo: sau khi xác minh sinh viên trực tiếp, trường đánh dấu thu hồi token cũ trên Bitmap và mint token mới sang ví mới kèm liên kết vết `replacedByTokenId`.
6. **Tại sao cần kiểm tra DNS-TXT và `InstitutionRegistry`?**
   → Vì Blockchain là mạng mở, bất kỳ ai cũng có thể deploy một Smart Contract giả mạo. `InstitutionRegistry` (mô phỏng cấp Bộ GD&ĐT) kết hợp kiểm tra DNS-TXT tên miền `.edu.vn` giúp nhà tuyển dụng chắc chắn 100% Smart Contract đang truy vấn là của đúng trường đại học đó.
7. **Tại sao lưu điểm dạng số nguyên `uint16` nhân 100 (VD: `9.50` → `950`)?**
   → EVM/Solidity không có kiểu dấu phẩy động (`float`/`double`) để đảm bảo tính tất định (deterministic) giữa tất cả các node. Lưu dạng fixed-point `uint16` vừa chính xác tuyệt đối 2 chữ số thập phân vừa tối ưu bộ nhớ (struct packing).
8. **Nếu 1 giảng viên câu kết với 1 sinh viên để sửa điểm sau khi thi thì sao?**
   → Sau khi Phòng Đào tạo chốt sổ (`lockCourse`), giảng viên không thể sửa điểm trực tiếp. Mọi yêu cầu phúc khảo đều phải qua 2 lớp phê duyệt độc lập (**Trưởng khoa** + **Phòng Đào tạo**), contract chặn tự duyệt (`SelfApprovalForbidden`) và mọi thay đổi đều bắn event lưu vết công khai vĩnh viễn (`GradeAppealExecuted`).
9. **Vì sao dùng Bitmap để thu hồi chứng chỉ thay vì `mapping(uint256 => bool)`?**
   → Mỗi `bool` trong mapping EVM vẫn chiếm trọn 1 storage slot 256-bit (~20,000 gas mỗi lần ghi mới). Dùng Bitmap nén 256 trạng thái thu hồi vào **1 slot duy nhất**, giảm **84–87% chi phí Gas** khi thu hồi hàng loạt!
10. **Hướng phát triển tiếp theo của đề tài là gì?**
    → Triển khai trên Layer-2 (Arbitrum / Base / Optimism) để giảm phí giao dịch thực tế xuống dưới 0.001 USD, nâng cấp mạch ZK hỗ trợ **ZK-Batch GPA** (tự động tính GPA ngay trong mạch ZK từ các lá Merkle mà không cần trường neo riêng `gpaCommitment`), và tích hợp ví di động **EBSI / W3C Digital Wallet**.
