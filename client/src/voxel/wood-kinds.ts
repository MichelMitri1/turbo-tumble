export const WOOD_KINDS = ['oak', 'birch', 'spruce', 'acacia', 'jungle', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'crimson', 'warped'] as const;
/** Woods that make boats (Java has no nether-wood boats), and their light, mid and dark plank colours. */
export const BOAT_WOODS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak'] as const;
export const BOAT_COLORS: Record<string, [number, number, number]> = {
  oak: [0xc29d62, 0xaf8f55, 0x7e6237], spruce: [0x886541, 0x735330, 0x4e371f], birch: [0xd7cb8d, 0xc0af70, 0x9d8c56],
  jungle: [0xb88764, 0x9e6f4e, 0x6e4a31], acacia: [0xc26d3f, 0xa85a32, 0x7c3f21], dark_oak: [0x5a3a1c, 0x472c15, 0x2c1a0c],
  mangrove: [0x7c3c33, 0x6c3229, 0x4b211b], cherry: [0xe5bdb5, 0xd6a89f, 0xa97c74], pale_oak: [0xe6dede, 0xd4cccc, 0x9f9797],
};
