// Films with 10 bits for each colour, and HDR. FFmpeg can turn them into what a screen shows too, but takes 5 times as long
// for it, and a second before the first HDR picture (1080p on a laptop, 2026-12): more than a phone has between pictures.
#include "colours.h"
#include <libavutil/imgutils.h>
#include <math.h>
#include <pthread.h>

/** An empty picture as large as `like`, in memory that was used for an earlier one. */
static int make_room(Plainer *p, AVFrame *to, const AVFrame *like, enum AVPixelFormat format) {
  const int size = av_image_get_buffer_size(format, like->width, like->height, 64);
  if (size < 0) return size;
  if (p->size != (size_t)size) {
    av_buffer_pool_uninit(&p->room);
    p->room = av_buffer_pool_init(size, NULL);
    p->size = p->room ? size : 0;
  }
  const int error = av_frame_copy_props(to, like);
  if (error < 0) return error;
  to->format = format;
  to->width = like->width;
  to->height = like->height;
  to->buf[0] = p->room ? av_buffer_pool_get(p->room) : NULL;
  if (!to->buf[0]) return AVERROR(ENOMEM);
  return av_image_fill_arrays(to->data, to->linesize, to->buf[0]->data, format, to->width, to->height, 64);
}

/** Four neighbours are rounded each in their own way, so that a sky stays smooth. */
static const int ROUND[2][2] = {{0, 2}, {3, 1}};

static void to_eight_bits(AVFrame *to, const AVFrame *from) {
  for (int plane = 0; plane < 3; plane++) {
    const int width = plane ? AV_CEIL_RSHIFT(from->width, 1) : from->width, height = plane ? AV_CEIL_RSHIFT(from->height, 1) : from->height;
    for (int y = 0; y < height; y++) {
      const uint16_t *in = (const uint16_t *)(from->data[plane] + y * from->linesize[plane]);
      uint8_t *out = to->data[plane] + y * to->linesize[plane];
      const int even = ROUND[y & 1][0], odd = ROUND[y & 1][1];
      for (int x = 0; x < width; x++) {
        const int value = (in[x] + (x & 1 ? odd : even)) >> 2;
        out[x] = value > 255 ? 255 : value;
      }
    }
  }
}

// ---- HDR ----

/** The table knows every 16th of the 1024 values of a brightness or colour. What lies between is mixed. */
enum { BITS = 4, STEP = 1 << BITS, STEPS = 1024 / STEP + 1 };
/** Red, green, blue, and nothing. */
typedef uint16_t Colour __attribute__((vector_size(8)));
typedef uint32_t Sum __attribute__((vector_size(16)));
typedef uint8_t Dot __attribute__((vector_size(4)));
#define SUM(colour) __builtin_convertvector(colour, Sum)

static int is_hdr(const AVFrame *f) {
  return f->color_trc == AVCOL_TRC_SMPTE2084 || f->color_trc == AVCOL_TRC_ARIB_STD_B67 || f->color_primaries == AVCOL_PRI_BT2020;
}

/** Light in a film with HDR: 1 is a white page, and a lamp or the sun is up to PEAK. */
static const double WHITE = 203, PEAK = 1000 / 203.0;

static void to_light(double rgb[3], enum AVColorTransferCharacteristic how) {
  if (how == AVCOL_TRC_SMPTE2084) {
    for (int i = 0; i < 3; i++) {
      const double e = pow(FFMAX(rgb[i], 0), 1 / 78.84375);
      rgb[i] = 10000 / WHITE * pow(FFMAX(e - 0.8359375, 0) / (18.8515625 - 18.6875 * e), 1 / 0.1593017578125);
    }
  } else if (how == AVCOL_TRC_ARIB_STD_B67) {
    for (int i = 0; i < 3; i++) rgb[i] = rgb[i] <= 0.5 ? FFMAX(rgb[i], 0) * rgb[i] / 3 : (exp((rgb[i] - 0.55991073) / 0.17883277) + 0.28466892) / 12;
    const double screen = PEAK * pow(0.2627 * rgb[0] + 0.678 * rgb[1] + 0.0593 * rgb[2], 0.2);
    for (int i = 0; i < 3; i++) rgb[i] *= screen;
  } else {
    for (int i = 0; i < 3; i++) rgb[i] = pow(FFMAX(rgb[i], 0), 2.4);
  }
}

/** Up to three quarters of white nothing changes. Above it there is less and less room, until PEAK is white. */
static double softer(double light) {
  const double from = 0.75, room = 1 - from, over = (light - from) / room, most = (PEAK - from) / room;
  return light <= from ? light : FFMIN(from + room * over * (1 + over / (most * most)) / (1 + over), 1);
}

/** What the table says of one brightness and colour: the light of that dot, on a screen without HDR. */
static Colour plain(const AVFrame *film, int y, int u, int v) {
  const int full = film->color_range == AVCOL_RANGE_JPEG;
  const double bright = full ? y / 1023.0 : (y - 64) / 876.0, blue = (u - 512) / (full ? 1023 : 896.0), red = (v - 512) / (full ? 1023 : 896.0);
  double rgb[3] = {bright + 1.4746 * red, bright - 0.16455 * blue - 0.57135 * red, bright + 1.8814 * blue};
  to_light(rgb, film->color_trc);
  // The wide colours of BT.2020 in those of an ordinary screen, BT.709.
  const double r = FFMAX(1.6605 * rgb[0] - 0.5876 * rgb[1] - 0.0728 * rgb[2], 0);
  const double g = FFMAX(-0.1246 * rgb[0] + 1.1329 * rgb[1] - 0.0083 * rgb[2], 0);
  const double b = FFMAX(-0.0182 * rgb[0] - 0.1006 * rgb[1] + 1.1187 * rgb[2], 0);
  const double most = FFMAX3(r, g, b), less = most > 0 ? softer(most) / most : 0;
  return (Colour){65535 * pow(r * less, 1 / 2.4), 65535 * pow(g * less, 1 / 2.4), 65535 * pow(b * less, 1 / 2.4)};
}

/** Made at a film's first picture. It takes about as long as five more. */
static int fill_table(Plainer *p, const AVFrame *film) {
  const int made_for[2] = {film->color_trc, film->color_range};
  if (p->table && !memcmp(p->made_for, made_for, sizeof(made_for))) return 0;
  if (!p->table && !(p->table = av_malloc_array(STEPS * STEPS * STEPS, sizeof(Colour)))) return AVERROR(ENOMEM);
  Colour *next = p->table;
  for (int u = 0; u < STEPS; u++)
    for (int v = 0; v < STEPS; v++)
      for (int y = 0; y < STEPS; y++) *next++ = plain(film, y * STEP, u * STEP, v * STEP);
  memcpy(p->made_for, made_for, sizeof(made_for));
  return 0;
}

typedef struct {
  const Colour *table;
  AVFrame *to;
  const AVFrame *from;
  int row, end;
} Rows;

static void *from_table(void *some) {
  const Rows *of = some;
  const Colour *table = of->table;
  const AVFrame *to = of->to, *from = of->from;
  const int half = 1 << (BITS - 1), last = from->height - 1;
  for (int row = of->row; row < of->end; row += 2) {
    // The last row twice when there is no pair for it.
    const int rows[2] = {row, FFMIN(row + 1, last)};
    const uint16_t *y[2], *u = (const uint16_t *)(from->data[1] + row / 2 * from->linesize[1]), *v = (const uint16_t *)(from->data[2] + row / 2 * from->linesize[2]);
    Dot *out[2];
    for (int i = 0; i < 2; i++) {
      y[i] = (const uint16_t *)(from->data[0] + rows[i] * from->linesize[0]);
      out[i] = (Dot *)(to->data[0] + rows[i] * to->linesize[0]);
    }
    for (int x = 0; x < from->width; x += 2) {
      // Four dots have the same colour, so what the table says of the colours around it is mixed for them together.
      const int blue = FFMIN(u[x / 2], 1023), red = FFMIN(v[x / 2], 1023), across = blue & (STEP - 1), down = red & (STEP - 1);
      const Colour *around[4] = {table + ((blue >> BITS) * STEPS + (red >> BITS)) * STEPS};
      around[1] = around[0] + STEPS;
      around[2] = around[0] + STEPS * STEPS;
      around[3] = around[2] + STEPS;
      const uint32_t part[4] = {(STEP - across) * (STEP - down), (STEP - across) * down, across * (STEP - down), across * down};
      Sum dark = {0}, light = {0};
      int mixed = -1;
      for (int at = x; at < x + 2 && at < from->width; at++) {
        for (int i = 0; i < 2; i++) {
          const int bright = FFMIN(y[i][at], 1023), place = bright >> BITS, rest = bright & (STEP - 1);
          if (place != mixed) {
            dark = light = (Sum){0};
            for (int k = 0; k < 4; k++) {
              dark += SUM(around[k][place]) * part[k];
              light += SUM(around[k][place + 1]) * part[k];
            }
            dark >>= 2 * BITS;
            light >>= 2 * BITS;
            mixed = place;
          }
          const Sum value = (dark * (uint32_t)(STEP - rest) + light * (uint32_t)rest + half) >> BITS;
          // From 16 bits to 8. 255 stays 255.
          out[i][at] = __builtin_convertvector((value - (value >> 8) + (uint32_t)(ROUND[i][at & 1] * 64 + 32)) >> 8, Dot);
        }
      }
    }
  }
  return NULL;
}

/** One processor of a phone takes longer for this than there is between two pictures. */
static void all_from_table(const Plainer *p, AVFrame *to, const AVFrame *from) {
  Rows part[8];
  pthread_t thread[8];
  const int parts = av_clip(p->threads, 1, 8), each = FFALIGN((from->height + parts - 1) / parts, 2);
  int helpers = 0;
  for (int i = 0; i < parts; i++) {
    part[i] = (Rows){p->table, to, from, i * each, FFMIN((i + 1) * each, from->height)};
    // The last part, and what nobody else can take, is done here.
    if (i == parts - 1 || pthread_create(&thread[helpers], NULL, from_table, &part[i])) from_table(&part[i]);
    else helpers++;
  }
  for (int i = 0; i < helpers; i++) pthread_join(thread[i], NULL);
}

int make_plainer(Plainer *p, AVFrame *to, const AVFrame *from) {
  if (from->format != AV_PIX_FMT_YUV420P10) return 0;
  const int hdr = is_hdr(from);
  int error = hdr ? fill_table(p, from) : 0;
  if (error >= 0) error = make_room(p, to, from, hdr ? AV_PIX_FMT_RGB0 : AV_PIX_FMT_YUV420P);
  if (error < 0) return error;
  if (!hdr) {
    to_eight_bits(to, from);
    return 1;
  }
  all_from_table(p, to, from);
  to->colorspace = AVCOL_SPC_RGB;
  to->color_range = AVCOL_RANGE_JPEG;
  to->color_primaries = AVCOL_PRI_BT709;
  to->color_trc = AVCOL_TRC_BT709;
  // How bright it was meant to be is dealt with.
  av_frame_remove_side_data(to, AV_FRAME_DATA_MASTERING_DISPLAY_METADATA);
  av_frame_remove_side_data(to, AV_FRAME_DATA_CONTENT_LIGHT_LEVEL);
  av_frame_remove_side_data(to, AV_FRAME_DATA_DYNAMIC_HDR_PLUS);
  return 1;
}

void free_plainer(Plainer *p) {
  av_buffer_pool_uninit(&p->room);
  av_freep(&p->table);
}
