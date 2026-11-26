/*
 * Flies one batch, a burn and a coast, through gonogo_principia.c against a stand-in
 * library, and reports what the request left allocated. Only the private copy and the
 * system text it was built from outlive a request.
 *
 * Usage: batch_recovery <stand-in library> <directory for the private copy>
 * Exit status 0 when nothing else is left, whether or not a fatal check was caught.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <execinfo.h>
#include <fcntl.h>
#include <link.h>
#include <math.h>
#include <pthread.h>
#include <setjmp.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>
#include <locale.h>

#define SLOTS 256
static struct { void *at; int line; } live[SLOTS];

static void *note(void *at, int line)
{
    for (int i = 0; at != NULL && i < SLOTS; i++) {
        if (live[i].at == NULL) {
            live[i].at = at;
            live[i].line = line;
            break;
        }
    }
    return at;
}

static void forget(void *at)
{
    for (int i = 0; at != NULL && i < SLOTS; i++) {
        if (live[i].at == at) {
            live[i].at = NULL;
            break;
        }
    }
}

static void *kept_malloc(size_t size, int line) { return note(malloc(size), line); }
static void *kept_calloc(size_t count, size_t size, int line) { return note(calloc(count, size), line); }
static char *kept_strdup(const char *text, int line) { return note(strdup(text), line); }
static void *kept_realloc(void *at, size_t size, int line)
{
    forget(at);
    return note(realloc(at, size), line);
}
static void kept_free(void *at)
{
    forget(at);
    free(at);
}

#undef strdup
#define malloc(size) kept_malloc((size), __LINE__)
#define calloc(count, size) kept_calloc((count), (size), __LINE__)
#define realloc(at, size) kept_realloc((at), (size), __LINE__)
#define strdup(text) kept_strdup((text), __LINE__)
#define free(at) kept_free(at)

#include "../../mod/native/gonogo_principia.c"

int main(int argc, char **argv)
{
    if (argc != 3) {
        return 2;
    }
    gonogo_principia_init();
    char request[8192];
    snprintf(request, sizeof request,
             "B\t%s\t%s\t0\t1\t2\n"
             "10\t1\t1\t2\t3\t4\t5\t6\t12\t3\t1\t10,1,0,0,5,1\t1\n"
             "10\t1\t1\t2\t3\t4\t5\t6\t12\t3\t1\n"
             "S\t0\t0\t0",
             argv[1], argv[2]);
    char *reply = serve(request);
    puts(reply);
    free(reply);

    int left = 0;
    for (int i = 0; i < SLOTS; i++) {
        if (live[i].at != NULL) {
            left++;
            fprintf(stderr, "still allocated from line %d\n", live[i].line);
        }
    }
    return left == 2 ? 0 : 1;
}
