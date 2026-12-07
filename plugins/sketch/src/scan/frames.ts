// Cuts a stream of JPEGs stuck end to end (MJPEG) back into pictures.
import { Buffer } from "node:buffer";

/** "End of image". It can't appear inside the picture data ffmpeg writes. */
const END = Buffer.from([0xff, 0xd9]);

export class JpegSplitter {
  private rest = Buffer.alloc(0);
  private searched = 0;

  /** The pictures completed by this piece of the stream. */
  push(chunk: Uint8Array): Buffer[] {
    this.rest = Buffer.concat([this.rest, chunk]);
    const out: Buffer[] = [];
    for (;;) {
      const at = this.rest.indexOf(END, this.searched);
      if (at < 0) break;
      out.push(this.rest.subarray(0, at + END.length));
      this.rest = this.rest.subarray(at + END.length);
      this.searched = 0;
    }
    // The marker may be split between two pieces.
    this.searched = Math.max(0, this.rest.length - 1);
    return out;
  }
}
