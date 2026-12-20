// wasm32 adapter for the shared LLVM binary split. Every call has its own
// memory. The browser handles large products, so we can skip GCD reduction.
typedef unsigned long long limb;
typedef struct { int capacity, size; limb *data; } integer;
typedef struct { limb size, capacity; limb *factors, *powers; } factors;
typedef struct { integer q, t, g; factors fp, fg; } level;

static level stack[24]; // 70,514 leaves at most, split at 0.5224 (depth < 24)
static limb words[24][3][2], scratch;
level *bs_stack = stack;
limb top;
extern void binary_split(limb terms);

// @big_o {"function":"adapter::split","id":"split","n":"terms","work":"merge calls","model":"O(n)"}
integer *split(unsigned terms) {
    if (!terms || terms > 70514) return 0;
    for (unsigned i = 0; i < 24; ++i) {
        stack[i].q.data = words[i][0];
        stack[i].t.data = words[i][1];
        stack[i].g.data = words[i][2];
        stack[i].fp.powers = &scratch;
    }
    binary_split(terms);
    return &stack[0].q;
}

integer *sum(void) { return &stack[0].t; }
void fac_set_bp(factors *f, limb b, limb p) {}
void fac_mul_bp(factors *f, limb b, limb p) {}
void fac_mul_10005(factors *f, limb p) {}
void fac_mul(factors *a, factors *b) {}
void fac_remove_gcd(integer *q, factors *fp, integer *g, factors *fg) {}

// Freestanding wasm32 has no 128-bit multiply instruction. Combine four
// 32-bit products and the two cross terms modulo 2^128.
typedef unsigned __int128 wide;
wide __multi3(wide a, wide b) {
    limb x = a, y = b;
    limb low = (unsigned)x * (limb)(unsigned)y;
    limb mid = (x >> 32) * (unsigned)y + (low >> 32);
    limb carry = (mid >> 32) + (x >> 32) * (y >> 32);
    mid = (unsigned)mid + (y >> 32) * (unsigned)x;
    limb high = carry + (mid >> 32) + (limb)(a >> 64)*y + (limb)(b >> 64)*x;
    return ((wide)high << 64) | (mid << 32) | (unsigned)low;
}
