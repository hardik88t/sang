// The decoders a phone can lack, from FFmpeg, for the player (player/Ffmpeg.kt).
// One `Decoder` for each track that plays. Only one thread at a time uses it, except `show`, which needs none.
#include <android/native_window_jni.h>
#include <jni.h>
#include <libavcodec/avcodec.h>
#include <libavutil/channel_layout.h>
#include <libavutil/container_fifo.h>
#include <libavutil/opt.h>
#include <libswresample/swresample.h>
#include <libswscale/swscale.h>
#include <string.h>
#include "colours.h"

#define FROM_KOTLIN(type, name) JNIEXPORT type JNICALL Java_app_sang_watch_player_Ffmpeg_##name
#define NEXT(env, self) (void)env, (void)self

/** As in player/Ffmpeg.kt. A broken piece is left out; anything else ends the film. */
enum { NOTHING = 0, BROKEN_PIECE = -1, FAILED = -2, PLACES = 4 };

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

  // Pictures that came before anyone asked. The next to be asked for is the first of these.
  AVContainerFifo *early;
  // Pictures that wait for their moment. The player says which place is free.
  AVFrame *ready[PLACES];
  Plainer plainer;
  // For the moment itself. Only `show` uses them.
  SwsContext *painter;
  AVFrame *screen;
} Decoder;

static Decoder *decoder(jlong at) { return (Decoder *)(intptr_t)at; }

static void let_go(Decoder *d) {
  avcodec_free_context(&d->codec);
  av_packet_free(&d->packet);
  av_frame_free(&d->frame);
  swr_free(&d->mixer);
  av_channel_layout_uninit(&d->from);
  av_channel_layout_uninit(&d->to);
  av_container_fifo_free(&d->early);
  for (int i = 0; i < PLACES; i++) av_frame_free(&d->ready[i]);
  free_plainer(&d->plainer);
  sws_free_context(&d->painter);
  av_frame_free(&d->screen);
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
    for (int i = 0; i < PLACES; i++)
      if (!(d->ready[i] = av_frame_alloc())) goto wrong;
    d->early = av_container_fifo_alloc_avframe(0);
    d->painter = sws_alloc_context();
    d->screen = av_frame_alloc();
    if (!d->early || !d->painter || !d->screen) goto wrong;
    d->painter->flags = SWS_BILINEAR;
    d->painter->threads = threads;
    d->plainer.threads = threads;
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
  Decoder *d = decoder(at);
  avcodec_flush_buffers(d->codec);
  if (d->early) av_container_fifo_drain(d->early, av_container_fifo_can_read(d->early));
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

/** What the film says of its colours, or what its size tells of an old one that says nothing. */
static void know_colours(AVFrame *f) {
  if (f->colorspace == AVCOL_SPC_UNSPECIFIED || !sws_test_colorspace(f->colorspace, 0))
    f->colorspace = f->height < 720 ? AVCOL_SPC_SMPTE170M : AVCOL_SPC_BT709;
  if (!sws_test_primaries(f->color_primaries, 0)) f->color_primaries = AVCOL_PRI_UNSPECIFIED;
  if (!sws_test_transfer(f->color_trc, 0)) f->color_trc = AVCOL_TRC_UNSPECIFIED;
  f->flags &= ~AV_FRAME_FLAG_INTERLACED; // Shown whole, as a television film on a computer.
}

/**
 * Puts a piece in. FFmpeg takes none while it still has a picture to give, and some key pictures let several go at once:
 * those wait here. A piece that is left out would take every picture with it up to the next key picture.
 */
static int put_in(JNIEnv *env, Decoder *d, jobject data, jint size, int64_t time) {
  int sent;
  while ((sent = send(env, d, data, size, time)) == AVERROR(EAGAIN)) {
    int error = avcodec_receive_frame(d->codec, d->frame);
    if (!error) error = av_container_fifo_write(d->early, d->frame, 0);
    // A broken picture is gone with this. The piece it kept waiting isn't broken.
    if (error < 0 && error != AVERROR(EAGAIN) && error != AVERROR_INVALIDDATA) return error;
  }
  return sent;
}

/**
 * 1: a picture lies in `place`, and `about` says its moment, width and height. They come later than they go in, and in
 * another order.
 */
FROM_KOTLIN(jint, decodePicture)(JNIEnv *env, jobject self, jlong at, jobject data, jint size, jlong time, jint place, jlongArray about) {
  NEXT(env, self);
  Decoder *d = decoder(at);
  const int sent = put_in(env, d, data, size, time);
  int got = av_container_fifo_read(d->early, d->frame, 0);
  if (got < 0) got = avcodec_receive_frame(d->codec, d->frame);
  if (got < 0) {
    if (sent < 0) return wrong(sent);
    return got == AVERROR(EAGAIN) ? NOTHING : wrong(got);
  }
  know_colours(d->frame);
  const jlong facts[] = {d->frame->pts, d->frame->width, d->frame->height};
  (*env)->SetLongArrayRegion(env, about, 0, 3, facts);
  av_frame_unref(d->ready[place]);
  const int plainer = make_plainer(&d->plainer, d->ready[place], d->frame);
  if (!plainer) av_frame_move_ref(d->ready[place], d->frame);
  av_frame_unref(d->frame);
  return plainer < 0 ? FAILED : 1;
}

FROM_KOTLIN(void, letGo)(JNIEnv *env, jobject self, jlong at, jint place) {
  NEXT(env, self);
  av_frame_unref(decoder(at)->ready[place]);
}

/**
 * Puts a picture on the screen now, as red, green and blue: which other colours a surface takes differs from phone to
 * phone, and from Android to Android.
 */
static int paint(Decoder *d, const AVFrame *from, const ANativeWindow_Buffer *out) {
  AVFrame *to = d->screen;
  to->format = AV_PIX_FMT_RGB0;
  to->width = from->width;
  to->height = from->height;
  to->colorspace = AVCOL_SPC_RGB;
  to->color_range = AVCOL_RANGE_JPEG;
  to->color_primaries = from->color_primaries;
  to->color_trc = from->color_trc;
  to->data[0] = out->bits;
  to->linesize[0] = out->stride * 4;
  return sws_scale_frame(d->painter, to, from);
}

FROM_KOTLIN(jboolean, show)(JNIEnv *env, jobject self, jlong at, jint place, jobject surface) {
  NEXT(env, self);
  Decoder *d = decoder(at);
  const AVFrame *picture = d->ready[place];
  ANativeWindow *window = ANativeWindow_fromSurface(env, surface);
  if (!window) return JNI_FALSE;
  ANativeWindow_Buffer out;
  int error = ANativeWindow_setBuffersGeometry(window, picture->width, picture->height, WINDOW_FORMAT_RGBX_8888);
  if (!error) error = ANativeWindow_lock(window, &out, NULL);
  if (!error) {
    error = paint(d, picture, &out);
    ANativeWindow_unlockAndPost(window);
  }
  ANativeWindow_release(window);
  return error < 0 ? JNI_FALSE : JNI_TRUE;
}
