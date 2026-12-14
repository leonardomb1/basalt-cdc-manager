const NEWLINE = 10;

export async function* readFrames(stream: ReadableStream<Uint8Array>) {
  let buffer = new Uint8Array();
  let skip = 0;

  for await (const chunk of stream) {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const skipped = Math.min(skip, buffer.length);
      buffer = buffer.subarray(skipped);
      skip -= skipped;

      const end = buffer.indexOf(NEWLINE);
      if (skip > 0 || end < 0) break;
      const frame = JSON.parse(new TextDecoder().decode(buffer.subarray(0, end)));
      buffer = buffer.subarray(end + 1);
      if (frame.type === "data") skip = frame.len;
      else yield frame;
    }
  }
}
