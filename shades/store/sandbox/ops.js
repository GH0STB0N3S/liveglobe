// The instructions a sandbox program is made of. Every one is its number, then its operands: places in the memory, or
// where to go on, or a plain number (#). The watch has the same list (fenix8-face repo, shades/app/source/Box.mc).
//   d: where the result goes   a b c ...: where the values are   L: where in the program to go on
export const NAMES = {
  END: 0, JMP: 1, JF: 2, JT: 3, JLT: 4, JGE: 5, JEQ: 6, JNE: 7,                                    // L; a L; a b L
  MOV: 8, ADD: 9, SUB: 10, MUL: 11, DIV: 12, MOD: 13, NEG: 14, NOT: 15,                            // d a b; d a
  GET: 16, PUT: 17, FLD: 18, SFLD: 19, NEXT: 20, PUSH: 21, LEN: 22, CALL: 23, RET: 24,             // d a b; a b c; d a #; a # c; d a i L; a b; d a; L
  LT: 25, LE: 26, EQ: 27, NE: 28, NUL: 29, TEQ: 30, CAT: 31, STR: 32,                              // d a b; NUL and STR d a
  FLOOR: 33, ABS: 34, MIN: 35, MAX: 36, RND: 37, SIN: 38, COS: 39, SQRT: 40, ATAN2: 41, POW: 42,   // RND d
  BITS: 43, LIST: 44, FILL: 45, TAKE: 46, CUT: 47, SLICE: 48, FIND: 49,                            // d # a b; d #n s1...sn; d n v; d a i; a i n; d a from to; d a v
  TFIND: 50, TLEN: 51, CHAR: 52, FMT: 53, PAD: 54, UPPER: 55, NUM: 56, REV: 57, RANDI: 58, MATH: 59,     // d a b; d a; d a i; d a n; d a n fill; d # a; d a; a; d a b; d # a
  CLEAR: 60, COLOR: 61, PEN: 62, LINE: 63, RECT: 64, BOX: 65, CIRCLE: 66, DISC: 67, ARC: 68, POLY: 69,
  ROUND: 70, TEXT: 71, IMAGE: 72, PICTURE: 73, WIDTH: 74, BUZZ: 75, BEEP: 76, FPS: 77, KEYS: 78, TELL: 79,
  TIME: 80, DT: 81, CLOCK: 82, TILT: 83, LOG: 84, FRONT: 85,                                                              // d; d; d #; d #; a; a b
};
// how many numbers one takes, itself included; LIST takes 3 and one for each thing in it
export const SIZE = [1, 2, 3, 3, 4, 4, 4, 4, 3, 4, 4, 4, 4, 4, 3, 3, 4, 4, 4, 4, 5, 3, 3, 2, 1, 4, 4, 4, 4, 3, 4, 4, 3,
  3, 3, 4, 4, 2, 3, 3, 3, 4, 4, 5, 3, 4, 4, 4, 5, 4, 4, 3, 4, 4, 5, 4, 3, 2, 4, 4, 2, 2, 2, 5, 5, 5, 4, 4, 6, 2, 6, 6, 4, 4, 4, 2, 3, 2, 3, 2, 2, 2, 3, 3, 2, 3];
export const MATHS = ['ceil', 'trunc', 'round', 'sign', 'tan', 'atan', 'asin', 'acos', 'exp', 'log'];
export const BITS = ['&', '|', '^', '<<', '>>', '>>>'];
export const CLOCK = ['year', 'month', 'day', 'weekday', 'hour', 'minute', 'second'];
// the letters of a picture: capitals bright, small ones dark; # and X are the colour set with color(); a dot, a dash or a space is a hole
export const INKS = {
  W: 0xFFFFFF, w: 0xAAAAAA, K: 0x000000, k: 0x555555, R: 0xFF0000, r: 0xAA0000, G: 0x00FF00, g: 0x00AA00, B: 0x0055FF, b: 0x0000AA, Y: 0xFFFF00, y: 0xAAAA00, O: 0xFF5500, o: 0xAA5500,
  P: 0xFF55AA, p: 0xAA0055, V: 0xAA00FF, v: 0x5500AA, C: 0x00FFFF, c: 0x00AAAA, A: 0xFFAA00, a: 0xAA5500, N: 0xAA5500, n: 0x550000, S: 0xAAAAAA, s: 0x555555, '#': -1, X: -1, x: -1, '.': null, '-': null, ' ': null, _: null,
};
// why a program can stop on the watch
export const WHY = {1: 'there is no such place in the list', 2: 'the list is empty', 3: 'there is nothing there (null)', 4: 'too much work in one go', 5: 'too much memory',
  6: 'too many or too big pictures: 16 at most, 2000 letters and 400 pieces of one colour each, not wider or higher than the screen', 7: 'the list is too long: 1000 at most', 8: 'a poly needs 3 to 60 corners'};
