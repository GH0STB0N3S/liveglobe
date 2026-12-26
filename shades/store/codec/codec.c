// Sound for the watch: MP3 or WAV into 16 kHz mono samples (miniaudio), and 20 ms of samples into one Opus packet
// and back (libopus). sound.js does the rest: Ogg pages, loudness, the jaw. build.sh makes codec.wasm from this.
#include <stdlib.h>
#include <opus.h>
#define MA_NO_DEVICE_IO
#define MA_NO_THREADING
#define MA_NO_ENCODING
#define MA_NO_FLAC
#define MA_NO_GENERATION
#define MA_NO_RESOURCE_MANAGER
#define MA_NO_NODE_GRAPH
#define MA_NO_ENGINE
#define MA_NO_STDIO
#define MA_API static
#define MINIAUDIO_IMPLEMENTATION
#include "miniaudio.h"

#define EXPORT(name) __attribute__((export_name(#name))) name
#define RATE 16000
#define LONGEST (RATE * 120 / 1000)     // an Opus packet holds 120 ms at most

static opus_int16 samples[LONGEST];
static unsigned char packet[1500];
static OpusEncoder *encoder;
static OpusDecoder *decoder;

void *EXPORT(take)(int bytes) { return malloc(bytes); }
opus_int16 *EXPORT(samples_at)(void) { return samples; }
unsigned char *EXPORT(packet_at)(void) { return packet; }

// a whole MP3 or WAV file into at most so many samples; how many there were, or -1 when it is none of these
int EXPORT(read_file)(const void *file, int size, opus_int16 *out, int most) {
  static ma_decoder d;
  ma_uint64 n = 0;
  ma_decoder_config c = ma_decoder_config_init(ma_format_s16, 1, RATE);
  c.resampling.linear.lpfOrder = MA_MAX_FILTER_ORDER;
  if (ma_decoder_init_memory(file, size, &c, &d) != MA_SUCCESS) return -1;
  ma_decoder_read_pcm_frames(&d, out, most, &n);
  ma_decoder_uninit(&d);
  return (int)n;
}

// one packet, put at packet_at(), into samples_at(); how many samples, or below 0 when it is broken
int EXPORT(read_packet)(int size) {
  int e = 0;
  if (!decoder) decoder = opus_decoder_create(RATE, 1, &e);
  return e ? e : opus_decode(decoder, packet, size, samples, LONGEST, 0);
}

// begins a recording; how many samples late the decoder will be
int EXPORT(write_start)(int bits_a_second) {
  int e = 0;
  opus_int32 late = 0;
  encoder = opus_encoder_create(RATE, 1, OPUS_APPLICATION_VOIP, &e);
  if (e) return e;
  opus_encoder_ctl(encoder, OPUS_SET_BITRATE(bits_a_second));
  opus_encoder_ctl(encoder, OPUS_SET_SIGNAL(OPUS_SIGNAL_VOICE));
  opus_encoder_ctl(encoder, OPUS_SET_MAX_BANDWIDTH(OPUS_BANDWIDTH_WIDEBAND));
  opus_encoder_ctl(encoder, OPUS_SET_COMPLEXITY(10));
  opus_encoder_ctl(encoder, OPUS_GET_LOOKAHEAD(&late));
  return late;
}
// 20 ms of samples, put at samples_at(), into packet_at(); its size
int EXPORT(write_packet)(void) { return opus_encode(encoder, samples, RATE / 50, packet, sizeof packet); }
