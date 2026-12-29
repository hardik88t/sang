// The decoders a phone can lack, from FFmpeg, for the player (player/Ffmpeg.kt).
// One `Decoder` for each track that plays. Only one thread at a time uses it, except `show`, which needs none.
#include <android/data_space.h>
#include <android/native_window_jni.h>
#include <jni.h>
#include <libavcodec/avcodec.h>
#include <libavutil/channel_layout.h>
#include <libavutil/imgutils.h>
#include <libavutil/opt.h>
#include <libswresample/swresample.h>
#include <libswscale/swscale.h>
#include <string.h>

#define FROM_KOTLIN(type, name) JNIEXPORT type JNICALL Java_app_sang_watch_player_Ffmpeg_##name
#define NEXT(env, self) (void)env, (void)self

/** As in player/Ffmpeg.kt. A broken piece is left out; anything else ends the film. */
enum { NOTHING = 0, BROKEN_PIECE = -1, FAILED = -2 };

typedef struct {
  AVCodecContext *codec;
  AVPacket *packet;
  AVFrame *frame;

  // What comes in may change halfway, as when a broadcast goes from 5.1 to stereo. What goes out stays as it was first.
  SwrContext *mixer;
  AVChannelLayout from, to;
  int format, from_rate, rate;
  uint8_t *sound;
  int bytes, room;

  struct SwsContext *painter;
} Decoder;

static Decoder *decoder(jlong at) { return (Decoder *)(intptr_t)at; }

static void let_go(Decoder *d) {
  avcodec_free_context(&d->codec);
  av_packet_free(&d->packet);
  av_frame_free(&d->frame);
  swr_free(&d->mixer);
  av_channel_layout_uninit(&d->from);
  av_channel_layout_uninit(&d->to);
  sws_freeContext(d->painter);
  av_free(d->sound);
  av_free(d);
}

FROM_KOTLIN(jlong, open)(JNIEnv *env, jobject self, jstring name, jbyteArray extra, jint rate, jint channels, jint threads) {
  NEXT(env, self);
  const char *called = (*env)->GetStringUTFChars(env, name, NULL);
  const AVCodec *codec = avcodec_find_decoder_by_name(called);
  (*env)->ReleaseStringUTFChars(env, name, called);
  if (!codec) return 0;

  Decoder *d = av_mallocz(sizeof(Decoder));
  if (!d) return 0;
  d->codec = avcodec_alloc_context3(codec);
  d->packet = av_packet_alloc();
  d->frame = av_frame_alloc();
  if (!d->codec || !d->packet || !d->frame) goto wrong;

  if (extra) {
    const jsize size = (*env)->GetArrayLength(env, extra);
    d->codec->extradata = av_mallocz(size + AV_INPUT_BUFFER_PADDING_SIZE);
    if (!d->codec->extradata) goto wrong;
    d->codec->extradata_size = size;
    (*env)->GetByteArrayRegion(env, extra, 0, size, (jbyte *)d->codec->extradata);
  }
  if (codec->type == AVMEDIA_TYPE_AUDIO) {
    d->codec->sample_rate = rate;
    if (channels > 0) av_channel_layout_default(&d->codec->ch_layout, channels);
  } else {
    d->codec->thread_count = threads;
    d->codec->thread_type = FF_THREAD_FRAME | FF_THREAD_SLICE;
    d->codec->pkt_timebase = (AVRational){1, 1000000};
  }
  if (avcodec_open2(d->codec, codec, NULL) < 0) goto wrong;
  return (jlong)(intptr_t)d;
wrong:
  let_go(d);
  return 0;
}

FROM_KOTLIN(void, close)(JNIEnv *env, jobject self, jlong at) {
  NEXT(env, self);
  let_go(decoder(at));
}

/** The film jumped: what is half done belongs to the old place. */
FROM_KOTLIN(void, flush)(JNIEnv *env, jobject self, jlong at) {
  NEXT(env, self);
  avcodec_flush_buffers(decoder(at)->codec);
}

/** `data`: a direct buffer. FFmpeg makes its own copy, with the empty bytes it wants behind it. */
static int send(JNIEnv *env, Decoder *d, jobject data, jint size, int64_t time) {
  d->packet->data = (*env)->GetDirectBufferAddress(env, data);
  d->packet->size = size;
  d->packet->pts = time;
  return avcodec_send_packet(d->codec, d->packet);
}

static int wrong(int error) { return error == AVERROR_INVALIDDATA ? BROKEN_PIECE : FAILED; }

// ---- Sound ----

/** Android wants the loudspeakers in this order, by how many there are. FFmpeg tells apart what is beside and behind. */
static uint64_t speakers(int count) {
  switch (count) {
    case 1: return AV_CH_LAYOUT_MONO;
    case 2: return AV_CH_LAYOUT_STEREO;
    case 3: return AV_CH_LAYOUT_SURROUND;
    case 4: return AV_CH_LAYOUT_QUAD;
    case 5: return AV_CH_LAYOUT_5POINT0_BACK;
    case 6: return AV_CH_LAYOUT_5POINT1_BACK;
    case 7: return AV_CH_LAYOUT_6POINT1_BACK;
    case 8: return AV_CH_LAYOUT_7POINT1;
    default: return 0;
  }
}

static int prepare_mixer(Decoder *d) {
  const AVFrame *f = d->frame;
  if (d->mixer && d->format == f->format && d->from_rate == f->sample_rate && !av_channel_layout_compare(&d->from, &f->ch_layout)) return 0;
  const uint64_t order = speakers(f->ch_layout.nb_channels);
  if (!order) return AVERROR(EINVAL);
  if (!d->rate) {
    d->rate = f->sample_rate;
    av_channel_layout_from_mask(&d->to, order);
  }
  av_channel_layout_uninit(&d->from);
  if (f->ch_layout.order == AV_CHANNEL_ORDER_UNSPEC) av_channel_layout_from_mask(&d->from, order);
  else av_channel_layout_copy(&d->from, &f->ch_layout);
  d->format = f->format;
  d->from_rate = f->sample_rate;
  swr_free(&d->mixer);
  const int error = swr_alloc_set_opts2(&d->mixer, &d->to, AV_SAMPLE_FMT_S16, d->rate, &d->from, d->format, d->from_rate, 0, NULL);
  return error < 0 ? error : swr_init(d->mixer);
}

static int take_in(Decoder *d) {
  const int error = prepare_mixer(d);
  if (error < 0) return error;
  const int one = d->to.nb_channels * 2, most = swr_get_out_samples(d->mixer, d->frame->nb_samples);
  if (most < 0) return most;
  if (d->bytes + most * one > d->room) {
    const int room = (d->bytes + most * one) * 2;
    uint8_t *bigger = av_realloc(d->sound, room);
    if (!bigger) return AVERROR(ENOMEM);
    d->sound = bigger;
    d->room = room;
  }
  uint8_t *out = d->sound + d->bytes;
  const int made = swr_convert(d->mixer, &out, most, (const uint8_t *const *)d->frame->extended_data, d->frame->nb_samples);
  if (made > 0) d->bytes += made * one;
  return made;
}

/** How many bytes of sound that gave. `takeSound` fetches them. */
FROM_KOTLIN(jint, decodeSound)(JNIEnv *env, jobject self, jlong at, jobject data, jint size) {
  NEXT(env, self);
  Decoder *d = decoder(at);
  d->bytes = 0;
  int error = send(env, d, data, size, AV_NOPTS_VALUE);
  if (error < 0) return wrong(error);
  // One piece of a film can hold several of the decoder's own.
  while ((error = avcodec_receive_frame(d->codec, d->frame)) >= 0) {
    error = take_in(d);
    av_frame_unref(d->frame);
    if (error < 0) return FAILED;
  }
  if (error == AVERROR(EAGAIN) || d->bytes > 0) return d->bytes;
  return wrong(error);
}

FROM_KOTLIN(void, takeSound)(JNIEnv *env, jobject self, jlong at, jobject into) {
  NEXT(env, self);
  memcpy((*env)->GetDirectBufferAddress(env, into), decoder(at)->sound, decoder(at)->bytes);
}

FROM_KOTLIN(jint, soundRate)(JNIEnv *env, jobject self, jlong at) {
  NEXT(env, self);
  return decoder(at)->rate;
}

FROM_KOTLIN(jint, soundChannels)(JNIEnv *env, jobject self, jlong at) {
  NEXT(env, self);
  return decoder(at)->to.nb_channels;
}

// ---- Pictures ----

/** 1 when there is a picture. They come later than they go in, and in another order: `about` says which one it is. */
FROM_KOTLIN(jint, decodePicture)(JNIEnv *env, jobject self, jlong at, jobject data, jint size, jlong time) {
  NEXT(env, self);
  Decoder *d = decoder(at);
  int sent = send(env, d, data, size, time);
  const int got = avcodec_receive_frame(d->codec, d->frame);
  // It was full, and now it isn't.
  if (sent == AVERROR(EAGAIN)) sent = send(env, d, data, size, time);
  if (got >= 0) return 1;
  if (sent < 0) return wrong(sent);
  return got == AVERROR(EAGAIN) ? NOTHING : wrong(got);
}

static int colours(const AVFrame *f) {
  const int full = f->color_range == AVCOL_RANGE_JPEG;
  // Old films say nothing. Then their size tells.
  const int old = f->colorspace == AVCOL_SPC_BT470BG || f->colorspace == AVCOL_SPC_SMPTE170M ||
                  (f->colorspace == AVCOL_SPC_UNSPECIFIED && f->height < 720);
  if (old) return full ? (int)ADATASPACE_JFIF : (int)ADATASPACE_BT601_625;
  return full ? (int)ADATASPACE_STANDARD_BT709 | (int)ADATASPACE_TRANSFER_SMPTE_170M | (int)ADATASPACE_RANGE_FULL : (int)ADATASPACE_BT709;
}

/** What `decodePicture` gave: its moment, width, height, colours and the lengths of its lines. */
FROM_KOTLIN(void, about)(JNIEnv *env, jobject self, jlong at, jlongArray into) {
  NEXT(env, self);
  const AVFrame *f = decoder(at)->frame;
  const jlong facts[] = {f->pts, f->width, f->height, colours(f), FFALIGN(f->width, 32), FFALIGN((f->width + 1) / 2, 16)};
  (*env)->SetLongArrayRegion(env, into, 0, 6, facts);
}

/** Its pixels, 8 bits deep, one plane after the other: Y, U, V. */
FROM_KOTLIN(jboolean, takePicture)(JNIEnv *env, jobject self, jlong at, jobject into) {
  NEXT(env, self);
  Decoder *d = decoder(at);
  AVFrame *f = d->frame;
  const int wide = FFALIGN(f->width, 32), half = FFALIGN((f->width + 1) / 2, 16);
  uint8_t *y = (*env)->GetDirectBufferAddress(env, into);
  uint8_t *u = y + (size_t)wide * f->height, *v = u + (size_t)half * ((f->height + 1) / 2);
  uint8_t *const planes[4] = {y, u, v, NULL};
  const int lines[4] = {wide, half, half, 0};
  int done = 1;
  if (f->format == AV_PIX_FMT_YUV420P || f->format == AV_PIX_FMT_YUVJ420P) {
    av_image_copy(planes, lines, (const uint8_t **)f->data, f->linesize, AV_PIX_FMT_YUV420P, f->width, f->height);
  } else {
    d->painter = sws_getCachedContext(d->painter, f->width, f->height, f->format, f->width, f->height, AV_PIX_FMT_YUV420P, SWS_BILINEAR, NULL, NULL, NULL);
    done = d->painter && sws_scale(d->painter, (const uint8_t *const *)f->data, f->linesize, 0, f->height, planes, lines) > 0;
  }
  av_frame_unref(f);
  return done ? JNI_TRUE : JNI_FALSE;
}

static void lines(uint8_t *to, int to_step, const uint8_t *from, int from_step, int width, int height) {
  for (int row = 0; row < height; row++) memcpy(to + (size_t)row * to_step, from + (size_t)row * from_step, width);
}

/** Puts a picture on the screen now. */
FROM_KOTLIN(jboolean, show)(JNIEnv *env, jobject self, jobject surface, jobject data, jint width, jint height, jint wide, jint half, jint space) {
  NEXT(env, self);
  ANativeWindow *window = ANativeWindow_fromSurface(env, surface);
  if (!window) return JNI_FALSE;
  const int yv12 = 0x32315659;
  ANativeWindow_Buffer out;
  int error = 0;
  if (ANativeWindow_getWidth(window) != width || ANativeWindow_getHeight(window) != height || ANativeWindow_getFormat(window) != yv12)
    error = ANativeWindow_setBuffersGeometry(window, width, height, yv12);
  if (!error) error = ANativeWindow_setBuffersDataSpace(window, space);
  if (!error) error = ANativeWindow_lock(window, &out, NULL);
  if (!error) {
    const uint8_t *y = (*env)->GetDirectBufferAddress(env, data);
    const int low = (height + 1) / 2, across = (width + 1) / 2;
    const uint8_t *u = y + (size_t)wide * height, *v = u + (size_t)half * low;
    uint8_t *to = out.bits;
    const int step = FFALIGN(out.stride / 2, 16);
    lines(to, out.stride, y, wide, width, height);
    // Android has V before U.
    to += (size_t)out.stride * out.height;
    lines(to, step, v, half, across, low);
    lines(to + (size_t)step * ((out.height + 1) / 2), step, u, half, across, low);
    error = ANativeWindow_unlockAndPost(window);
  }
  ANativeWindow_release(window);
  return error ? JNI_FALSE : JNI_TRUE;
}
