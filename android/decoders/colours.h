#include <libavutil/buffer.h>
#include <libavutil/frame.h>

/** Makes plainer pictures of those that few screens, and no fast way to the screen, can take. */
typedef struct {
  /** How many of them may work on one picture. */
  int threads;
  AVBufferPool *room;
  size_t size;
  // For HDR: what each brightness and colour becomes, and which film's colours it was made for.
  void *table;
  int made_for[2];
} Plainer;

/** 1: `to` is a plainer picture now. 0: `from` can stay as it is. Below 0: an error of FFmpeg's. */
int make_plainer(Plainer *p, AVFrame *to, const AVFrame *from);
void free_plainer(Plainer *p);
