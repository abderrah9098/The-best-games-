package ma.haki.app;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;

/** Runs the voice converter on all fast cores. Several times quicker than inside the web page. No Android classes, so it can be tested on a computer. */
final class Native {
    interface Files { byte[] read(String name) throws IOException; }

    private final Files files;
    private OrtSession session;

    Native(Files files) { this.files = files; }

    /**
     * payload: base64 of little-endian [count] then, per tensor, [name length][name padded to 4][rank][dims][floats].
     * Returns base64 of the first output's floats.
     */
    synchronized String convert(String payload) throws OrtException, IOException {
        OrtEnvironment env = OrtEnvironment.getEnvironment();
        if (session == null) {
            OrtSession.SessionOptions o = new OrtSession.SessionOptions();
            o.setIntraOpNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors())));
            session = env.createSession(files.read("haki/lib/voice/convert.onnx"), o);
        }
        ByteBuffer in = ByteBuffer.wrap(Base64.getDecoder().decode(payload)).order(ByteOrder.LITTLE_ENDIAN);
        Map<String, OnnxTensor> feed = new HashMap<>();
        try {
            for (int n = in.getInt(); n > 0; n--) {
                int len = in.getInt();
                byte[] name = new byte[len];
                in.get(name);
                in.position((in.position() + 3) / 4 * 4);
                long[] dims = new long[in.getInt()];
                int size = 1;
                for (int i = 0; i < dims.length; i++) { dims[i] = in.getInt(); size = Math.multiplyExact(size, (int) dims[i]); }
                FloatBuffer data = ByteBuffer.allocateDirect(size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
                FloatBuffer part = in.slice().order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
                part.limit(size);
                data.put(part);
                data.rewind();
                in.position(in.position() + size * 4);
                feed.put(new String(name, StandardCharsets.US_ASCII), OnnxTensor.createTensor(env, data, dims));
            }
            try (OrtSession.Result r = session.run(feed)) {
                FloatBuffer out = ((OnnxTensor) r.get(0)).getFloatBuffer();
                ByteBuffer b = ByteBuffer.allocate(out.remaining() * 4).order(ByteOrder.LITTLE_ENDIAN);
                b.asFloatBuffer().put(out);
                return Base64.getEncoder().encodeToString(b.array());
            }
        } finally {
            for (OnnxTensor t : feed.values()) t.close();
        }
    }
}
