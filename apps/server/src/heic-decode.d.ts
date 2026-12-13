// heic-decode ships no types. It decodes the first top-level image of a HEIC/
// HEIF file (libheif compiled to WebAssembly) into straight RGBA pixels, with
// the container's rotation/mirroring transforms already applied.
declare module "heic-decode" {
  type DecodedImage = { width: number; height: number; data: Uint8ClampedArray };
  function decode(input: { buffer: Uint8Array }): Promise<DecodedImage>;
  export default decode;
}
