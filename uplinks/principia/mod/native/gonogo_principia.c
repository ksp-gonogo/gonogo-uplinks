/*
 * Runs a private copy of the player's Principia build inside the game's process,
 * so a prediction can start from a state the operator's command centre last heard.
 *
 * Principia allows one plugin per copy of its library, so the build is copied to a
 * file of its own, loaded with RTLD_DEEPBIND so it binds to its own globals rather
 * than the player's copy's, and the file is deleted once mapped. The player's plugin
 * is never touched. dlmopen would avoid the file, but a namespace cannot be given
 * back: dlclose leaves it allocated, and the static TLS runs out after twelve.
 *
 * A copy is never closed: its library keeps thread pools alive past any plugin, so
 * unloading it would leave threads on unmapped code. A restart deletes the plugin and
 * builds a new one in the same copy, which leaks nothing. Only a fatal check costs a
 * copy.
 *
 * Every call into the copy runs on a thread of this library's. Mono and Unity never
 * have frames on it, so a fatal check can be jumped out of with no managed frame
 * unwound. Recovery abandons the copy, because its locks and heap are in an unknown
 * state, and the Uplink stops asking: a fatal check most likely means the request was
 * wrong, so the same state would fail again, and every copy set aside keeps its pool
 * threads and heap until the game exits.
 *
 * A fatal check is a SIGABRT, and that signal is shared with the rest of the process,
 * so the handler looks at where it came from:
 *   - on this library's call thread, inside a call: jump out
 *   - on any other thread with the copy's code on its stack, one of the copy's own
 *     pool threads: that thread is parked for good and the copy is abandoned
 *   - anything else: whoever had the signal before, as if this library were not here
 * The player's own Principia aborting is the third case, and it aborts as it always has.
 *
 * Not covered, and it cannot be from a signal handler: a wild write in the copy, since
 * it shares an address space with the game.
 *
 * Request and reply are plain text, so the C# side needs no struct marshalling here.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <execinfo.h>
#include <link.h>
#include <locale.h>
#include <math.h>
#include <pthread.h>
#include <setjmp.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <sys/syscall.h>
#include <unistd.h>

/* The game's container has an older C library than a build machine does. */
__asm__(".symver dlopen,dlopen@GLIBC_2.2.5");
__asm__(".symver dlsym,dlsym@GLIBC_2.2.5");
__asm__(".symver dlclose,dlclose@GLIBC_2.2.5");
__asm__(".symver dlerror,dlerror@GLIBC_2.2.5");
__asm__(".symver dlinfo,dlinfo@GLIBC_2.3.3");
__asm__(".symver dladdr1,dladdr1@GLIBC_2.3.3");
__asm__(".symver pthread_create,pthread_create@GLIBC_2.2.5");
__asm__(".symver pthread_detach,pthread_detach@GLIBC_2.2.5");
__asm__(".symver backtrace,backtrace@GLIBC_2.2.5");
__asm__(".symver pthread_attr_setstacksize,pthread_attr_setstacksize@GLIBC_2.2.5");

typedef struct { double x, y, z; } XYZ;
typedef struct { XYZ q, p; } QP;
typedef struct { double w, x, y, z; } WXYZ;
typedef struct { double eccentricity, semimajor_axis, mean_motion, inclination, lan, argp, mean_anomaly; } Keplerian;
typedef struct { const char *degree, *order, *cos, *j, *sin; } GeoElement;
typedef struct {
    const char *name, *gm, *reference_instant, *min_radius, *mean_radius, *max_radius, *atmosphere_depth;
    bool has_ocean;
    const char *ra, *dec, *reference_angle, *angular_frequency, *reference_radius, *j2;
    const GeoElement *const *geopotential;
} BodyParameters;
typedef struct { const char *a, *b; } TwoStrings;
typedef struct { const char *a, *b, *c; } ThreeStrings;
typedef struct { const char *a; } OneString;

#define MAX_BODIES 256

/*
 * Principia names a body by an int index up to 2026101016-Lichnerowicz and by the
 * CityHash64 of its name from 2026110907-Lie on, in the same six calls. A key is held
 * wide either way: an older build reads the low 32 bits of the register or of the
 * pointed-to word, and on x86-64 those are the index.
 */
typedef uint64_t BodyKey;

typedef struct {
    void *handle;
    struct link_map *map;
    void *plugin;
    int vessels;
    char *system;
    volatile bool poisoned;
    uint64_t (*city_hash)(const char *);
    int body_count;
    int body_index[MAX_BODIES];
    BodyKey body_key[MAX_BODIES];
    void *(*new_plugin)(const char *, const char *, double);
    void (*delete_plugin)(void **);
    void (*init_ephemeris)(void *, const TwoStrings *, const TwoStrings *);
    void (*init_history)(void *, const TwoStrings *);
    void (*init_psychohistory)(void *, const ThreeStrings *);
    void (*init_downsampling)(void *, const OneString *);
    void (*insert_keplerian)(void *, BodyKey, const BodyKey *, const BodyParameters *, const Keplerian *);
    void (*insert_cartesian)(void *, BodyKey, const BodyKey *, const BodyParameters *, const char *, const char *, const char *, const char *, const char *, const char *);
    void (*end_initialization)(void *);
    void (*advance)(void *, double, double);
    void (*set_main_body)(void *, BodyKey);
    double (*current_time)(void *);
    void (*keep_vessel)(void *, const char *, const char *, BodyKey, bool, bool *);
    void (*insert_part)(void *, uint32_t, const char *, const char *, QP);
    void (*prepare_collisions)(void *);
    void (*free_vessels)(void *, double);
    void (*catch_up)(void *, void **);
    QP (*vessel_from_parent)(void *, BodyKey, const char *);
    QP (*celestial_from_parent)(void *, BodyKey);
    void (*delete_iterator)(void **);
    void (*suppress)(int);
    void (*stderr_logging)(int);
    /* Only a burn needs these, so a build without them still answers coasts. */
    void (*apply_force)(void *, uint32_t, XYZ);
    void (*keep_loaded_part)(void *, uint32_t, const char *, double, XYZ, XYZ, WXYZ, bool, const char *, BodyKey, QP, QP, WXYZ, XYZ, double);
} Copy;

#define MAX_TRACKED 64

static struct link_map *volatile tracked[MAX_TRACKED];
static Copy *volatile tracked_copy[MAX_TRACKED];
static volatile int tracked_count;

static __thread sigjmp_buf recover;
static __thread volatile sig_atomic_t in_call;
static struct sigaction previous_abort;

static int restarts;

static void on_abort(int signal_number, siginfo_t *info, void *context)
{
    (void)info;
    (void)context;
    if (in_call) {
        in_call = 0;
        siglongjmp(recover, 1);
    }

    void *frames[64];
    int depth = backtrace(frames, 64);
    for (int i = 0; i < depth; i++) {
        Dl_info where;
        struct link_map *map = NULL;
        if (!dladdr1(frames[i], &where, (void **)&map, RTLD_DL_LINKMAP) || map == NULL) {
            continue;
        }
        for (int t = 0; t < tracked_count; t++) {
            if (tracked[t] == map) {
                tracked_copy[t]->poisoned = true;
                for (;;) {
                    pause();
                }
            }
        }
    }

    sigaction(SIGABRT, &previous_abort, NULL);
    raise(signal_number);
}

#define SYMBOL(field, name)                                                  \
    do {                                                                     \
        *(void **)&copy->field = dlsym(copy->handle, "principia__" name);    \
        if (copy->field == NULL) {                                           \
            *missing = name;                                                 \
            return false;                                                    \
        }                                                                    \
    } while (0)

static bool bind_symbols(Copy *copy, const char **missing)
{
    SYMBOL(new_plugin, "NewPlugin");
    SYMBOL(delete_plugin, "DeletePlugin");
    SYMBOL(init_ephemeris, "InitializeEphemerisParameters");
    SYMBOL(init_history, "InitializeHistoryParameters");
    SYMBOL(init_psychohistory, "InitializePsychohistoryParameters");
    SYMBOL(init_downsampling, "InitializeDownsamplingParameters");
    SYMBOL(insert_keplerian, "InsertCelestialJacobiKeplerian");
    SYMBOL(insert_cartesian, "InsertCelestialAbsoluteCartesian");
    SYMBOL(end_initialization, "EndInitialization");
    SYMBOL(advance, "AdvanceTime");
    SYMBOL(set_main_body, "SetMainBody");
    SYMBOL(current_time, "CurrentTime");
    SYMBOL(keep_vessel, "InsertOrKeepVessel");
    SYMBOL(insert_part, "InsertUnloadedPart");
    SYMBOL(prepare_collisions, "PrepareToReportCollisions");
    SYMBOL(free_vessels, "FreeVesselsAndPartsAndCollectPileUps");
    SYMBOL(catch_up, "CatchUpLaggingVessels");
    SYMBOL(vessel_from_parent, "VesselFromParent");
    SYMBOL(celestial_from_parent, "CelestialFromParent");
    SYMBOL(delete_iterator, "IteratorDelete");
    SYMBOL(suppress, "SetSuppressedLogging");
    SYMBOL(stderr_logging, "SetStderrLogging");
    *(void **)&copy->apply_force = dlsym(copy->handle, "principia__PartApplyIntrinsicForce");
    *(void **)&copy->keep_loaded_part = dlsym(copy->handle, "principia__InsertOrKeepLoadedPart");
    /* Present exactly in the builds that name bodies by city. */
    *(void **)&copy->city_hash = dlsym(copy->handle, "principia__CityHash64");
    return true;
}

/*
 * The key this build knows a body by. An index the system never named has no name to
 * hash, so it gets a key no body has and the call it reaches fails its own check, which
 * the recovery catches.
 */
static BodyKey body_key(const Copy *copy, int index)
{
    if (copy->city_hash == NULL) {
        return (BodyKey)(uint32_t)index;
    }
    for (int i = 0; i < copy->body_count; i++) {
        if (copy->body_index[i] == index) {
            return copy->body_key[i];
        }
    }
    return 0;
}

/* Splits a line on tabs in place. An empty field is NULL. */
static int split(char *line, char **fields, int capacity)
{
    int count = 0;
    char *cursor = line;
    while (count < capacity) {
        char *tab = strchr(cursor, '\t');
        if (tab != NULL) {
            *tab = '\0';
        }
        fields[count++] = *cursor == '\0' ? NULL : cursor;
        if (tab == NULL) {
            break;
        }
        cursor = tab + 1;
    }
    return count;
}

typedef struct {
    int index;
    int parent;
    bool has_parent;
    BodyParameters parameters;
    bool has_elements;
    Keplerian elements;
    char *cartesian[6];
    bool has_cartesian;
    const GeoElement **geopotential;
    GeoElement *rows;
    int row_count;
} Body;

/* Builds the plugin from the system, at the given planetarium rotation in degrees. */
static void build_plugin(Copy *copy, char *system, double rotation)
{
    Body *bodies = calloc(MAX_BODIES, sizeof(Body));
    int body_count = 0;
    copy->body_count = 0;
    Body *body = NULL;
    char *cursor = system;
    while (cursor != NULL && *cursor != '\0') {
        char *newline = strchr(cursor, '\n');
        if (newline != NULL) {
            *newline = '\0';
        }
        char *f[18] = {0};
        int n = split(cursor, f, 18);
        char kind = f[0] == NULL ? '\0' : f[0][0];
        if (kind == 'S' && n >= 4) {
            copy->plugin = copy->new_plugin(f[1], f[2], rotation);
        } else if (kind == 'D') {
            OneString p = {f[1]};
            copy->init_downsampling(copy->plugin, &p);
        } else if (kind == 'H') {
            TwoStrings p = {f[1], f[2]};
            copy->init_history(copy->plugin, &p);
        } else if (kind == 'A') {
            TwoStrings accuracy = {f[1], f[2]};
            TwoStrings step = {f[3], f[4]};
            copy->init_ephemeris(copy->plugin, &accuracy, &step);
        } else if (kind == 'Y') {
            ThreeStrings p = {f[1], f[2], f[3]};
            copy->init_psychohistory(copy->plugin, &p);
        } else if (kind == 'B' && n >= 17 && body_count < MAX_BODIES) {
            body = &bodies[body_count++];
            body->index = (int)strtod(f[1], NULL);
            body->has_parent = f[2] != NULL;
            body->parent = f[2] == NULL ? 0 : (int)strtod(f[2], NULL);
            BodyParameters p = {f[3], f[4], f[5], f[6], f[7], f[8], f[9], f[10] != NULL && f[10][0] == '1',
                                f[11], f[12], f[13], f[14], f[15], f[16], NULL};
            body->parameters = p;
            copy->body_index[copy->body_count] = body->index;
            copy->body_key[copy->body_count] =
                copy->city_hash == NULL ? (BodyKey)(uint32_t)body->index : copy->city_hash(f[3] == NULL ? "" : f[3]);
            copy->body_count++;
        } else if (kind == 'E' && body != NULL && n >= 7) {
            Keplerian e = {strtod(f[1], NULL), NAN, strtod(f[2], NULL), strtod(f[3], NULL),
                           strtod(f[4], NULL), strtod(f[5], NULL), strtod(f[6], NULL)};
            body->elements = e;
            body->has_elements = true;
        } else if (kind == 'C' && body != NULL && n >= 7) {
            for (int i = 0; i < 6; i++) {
                body->cartesian[i] = f[i + 1];
            }
            body->has_cartesian = true;
        } else if (kind == 'G' && body != NULL && n >= 6) {
            body->rows = realloc(body->rows, sizeof(GeoElement) * (size_t)(body->row_count + 1));
            GeoElement row = {f[1], f[2], f[3], f[4], f[5]};
            body->rows[body->row_count++] = row;
        }
        cursor = newline == NULL ? NULL : newline + 1;
    }

    for (int i = 0; i < body_count; i++) {
        Body *b = &bodies[i];
        if (b->row_count > 0) {
            b->geopotential = calloc((size_t)b->row_count + 1, sizeof(GeoElement *));
            for (int r = 0; r < b->row_count; r++) {
                b->geopotential[r] = &b->rows[r];
            }
            b->parameters.geopotential = b->geopotential;
        }
        BodyKey parent_key = body_key(copy, b->parent);
        const BodyKey *parent = b->has_parent ? &parent_key : NULL;
        if (b->has_cartesian) {
            copy->insert_cartesian(copy->plugin, body_key(copy, b->index), parent, &b->parameters,
                                   b->cartesian[0], b->cartesian[1], b->cartesian[2],
                                   b->cartesian[3], b->cartesian[4], b->cartesian[5]);
        } else {
            copy->insert_keplerian(copy->plugin, body_key(copy, b->index), parent, &b->parameters,
                                   b->has_elements ? &b->elements : NULL);
        }
    }
    copy->end_initialization(copy->plugin);
    for (int i = 0; i < body_count; i++) {
        free(bodies[i].rows);
        free(bodies[i].geopotential);
    }
    free(bodies);
}

static char *refusal(const char *why)
{
    char *reply = malloc(strlen(why) + 64);
    sprintf(reply, "{\"ok\": false, \"reason\": \"%s\"}", why);
    return reply;
}

/*
 * The copy's fatal message goes to stderr, which the game's log does not hold, so stderr
 * points at memory for the length of each request and is then written back unchanged.
 * The program form needs none of this: a fatal check ends it, and its parent reads its stderr.
 */
static int saved_stderr = -1;
static FILE *captured;

static void capture_begin(void)
{
    if (saved_stderr >= 0) {
        return;
    }
    int memory = (int)syscall(SYS_memfd_create, "gonogo-principia-stderr", 0);
    captured = memory < 0 ? NULL : fdopen(memory, "w+");
    if (captured == NULL) {
        return;
    }
    fflush(stderr);
    saved_stderr = dup(2);
    dup2(fileno(captured), 2);
}

/* Ends a capture and returns the last fatal line it holds, with nothing in it that would break a reply, or NULL. */
static char *capture_end(void)
{
    if (saved_stderr < 0) {
        return NULL;
    }
    fflush(stderr);
    dup2(saved_stderr, 2);
    close(saved_stderr);
    saved_stderr = -1;

    char line[1024];
    char *found = NULL;
    rewind(captured);
    while (fgets(line, sizeof line, captured) != NULL) {
        size_t length = strlen(line);
        if (write(2, line, length) < 0) {
            break;
        }
        if (strstr(line, "Check failed") != NULL || (line[0] == 'F' && line[1] >= '0' && line[1] <= '9')) {
            free(found);
            found = strdup(line);
        }
    }
    fclose(captured);
    captured = NULL;
    for (char *c = found; c != NULL && *c != '\0'; c++) {
        if (*c == '"' || *c == '\\' || *c == '\n' || *c == '\r' || *c == '\t') {
            *c = ' ';
        }
    }
    return found;
}

/* A failure the Uplink stops for and writes to the game's log. */
static char *caught(const char *why)
{
    char *check = capture_end();
    char *reply = malloc(strlen(why) + (check == NULL ? 0 : strlen(check)) + 96);
    sprintf(reply, "{\"ok\": false, \"caught\": true, \"reason\": \"%s\", \"check\": \"%s\"}", why, check == NULL ? "" : check);
    free(check);
    return reply;
}

typedef struct { double t, x, y, z, vx, vy, vz; } Point;

static char *format_reply(double reached, const Point *points, int keep)
{
    size_t capacity = (size_t)keep * 7 * 28 + 128;
    char *reply = malloc(capacity);
    size_t at = (size_t)snprintf(reply, capacity, "{\"ok\": true, \"reachedUt\": %.17g, \"points\": \"", reached);
    for (int k = 0; k < keep; k++) {
        const Point *p = &points[k];
        at += (size_t)snprintf(reply + at, capacity - at, "%s%.17g,%.17g,%.17g,%.17g,%.17g,%.17g,%.17g",
                               k == 0 ? "" : ";", p->t, p->x, p->y, p->z, p->vx, p->vy, p->vz);
    }
    snprintf(reply + at, capacity - at, "\"}");
    return reply;
}

/*
 * Reads by flying the craft forward in the copy's own plugin and asking where it is.
 * These calls exist in every release, where the flight plan's rendered segment was
 * removed in 2026101016-Lichnerowicz; only how they name a body changes (see BodyKey).
 * A plugin only moves forward, so the next seed behind this one rebuilds it.
 */
static char *propagate(Copy *copy, double seed_ut, int parent, QP seed, double to_ut, int max_points, double rotation, int main_body)
{
    void *plugin = copy->plugin;
    /* Principia hangs the game's axes off the main body as well as the rotation. */
    if (main_body >= 0) {
        copy->set_main_body(plugin, body_key(copy, main_body));
    }
    if (seed_ut > copy->current_time(plugin)) {
        copy->advance(plugin, seed_ut, rotation);
    }
    double start = copy->current_time(plugin);

    char guid[64];
    snprintf(guid, sizeof guid, "00000000-0000-0000-0000-%012d", ++copy->vessels);
    bool inserted = false;
    copy->keep_vessel(plugin, guid, "gonogo seed", body_key(copy, parent), false, &inserted);
    copy->insert_part(plugin, (uint32_t)copy->vessels, "gonogo seed", guid, seed);
    copy->prepare_collisions(plugin);
    copy->free_vessels(plugin, 0.02);
    void *collided = NULL;
    copy->catch_up(plugin, &collided);
    if (collided != NULL) {
        copy->delete_iterator(&collided);
    }

    int count = max_points > 1 ? max_points : 2;
    Point *points = malloc(sizeof(Point) * (size_t)count);
    Point first = {start, seed.q.x, seed.q.y, seed.q.z, seed.p.x, seed.p.y, seed.p.z};
    points[0] = first;
    for (int i = 1; i < count; i++) {
        double ut = start + ((to_ut - start) * i) / (count - 1);
        copy->advance(plugin, ut, rotation);
        copy->keep_vessel(plugin, guid, "gonogo seed", body_key(copy, parent), false, &inserted);
        copy->prepare_collisions(plugin);
        copy->free_vessels(plugin, 0.02);
        collided = NULL;
        copy->catch_up(plugin, &collided);
        if (collided != NULL) {
            copy->delete_iterator(&collided);
        }
        QP state = copy->vessel_from_parent(plugin, body_key(copy, parent), guid);
        Point p = {copy->current_time(plugin), state.q.x, state.q.y, state.q.z, state.p.x, state.p.y, state.p.z};
        points[i] = p;
    }
    double reached = points[count - 1].t;

    for (int i = 0; i < count; i++) {
        if (!isfinite(points[i].x + points[i].y + points[i].z)) {
            free(points);
            return refusal("Principia returned a path with no numbers in it");
        }
    }
    char *reply = format_reply(reached, points, count);
    free(points);
    return reply;
}

/* One seed of a batch: what was asked, and the points read so far. */
typedef struct {
    double seed_ut, to_ut;
    int parent, centre, count;
    QP seed;
    char guid[64];
    bool inserted, done;
    Point *points;
    /* A burn: its windows, each from `ut` with force (kN) on the seed's axes, mass (t) and mass flow (kg/s). */
    int windows;
    double *window;
    uint32_t part;
    double first_step;
    double mu;
    /* Where the body the state is about sits about the main body, for a burn about another body. */
    QP parent_about_main;
    XYZ parent_acceleration;
    bool parent_placed;
    const char *refused;
} Batched;

#define WINDOW_FIELDS 6
/* The longest step of a burn, in seconds, so the falling mass is followed closely. */
#define BURN_STEP 1.0

/* A moment a batch stops at: seed `seed`'s point `k`, where point 0 is its insertion. */
typedef struct { double ut; int seed; int k; } Event;

static int by_moment(const void *a, const void *b)
{
    const Event *x = a, *y = b;
    if (x->ut != y->ut) {
        return x->ut < y->ut ? -1 : 1;
    }
    /* At one instant a seed is put in before anything is read, so every craft is there to keep. */
    bool x_in = x->k == 0 || x->k == -1, y_in = y->k == 0 || y->k == -1;
    if (x_in != y_in) {
        return x_in ? -1 : 1;
    }
    return x->seed - y->seed;
}

/* The window of burn `b` in force at `ut`: the last one starting at or before it. */
static const double *window_at(const Batched *b, double ut)
{
    const double *w = &b->window[0];
    for (int i = 1; i < b->windows; i++) {
        if (b->window[i * WINDOW_FIELDS] <= ut + 1e-9) {
            w = &b->window[i * WINDOW_FIELDS];
        }
    }
    return w;
}

/*
 * The state `seconds` before `state`, under the one body it is about, by fourth-order
 * Runge-Kutta in tenth-of-a-second steps. Over one step of a burn the other bodies move a
 * craft by well under a millimetre, so this is the copy's own state there to that.
 */
static QP before(QP state, double mu, double seconds)
{
    int steps = (int)ceil(seconds / 0.1);
    double h = -seconds / (steps > 0 ? steps : 1);
    double y[6] = {state.q.x, state.q.y, state.q.z, state.p.x, state.p.y, state.p.z};
    for (int i = 0; i < steps; i++) {
        double k[4][6], t[6];
        for (int stage = 0; stage < 4; stage++) {
            double scale = stage == 0 ? 0.0 : stage == 3 ? h : h / 2;
            for (int j = 0; j < 6; j++) {
                t[j] = y[j] + (stage == 0 ? 0.0 : scale * k[stage - 1][j]);
            }
            double r = sqrt(t[0] * t[0] + t[1] * t[1] + t[2] * t[2]);
            double g = -mu / (r * r * r);
            k[stage][0] = t[3];
            k[stage][1] = t[4];
            k[stage][2] = t[5];
            k[stage][3] = g * t[0];
            k[stage][4] = g * t[1];
            k[stage][5] = g * t[2];
        }
        for (int j = 0; j < 6; j++) {
            y[j] += h / 6 * (k[0][j] + 2 * k[1][j] + 2 * k[2][j] + k[3][j]);
        }
    }
    QP out = {{y[0], y[1], y[2]}, {y[3], y[4], y[5]}};
    return out;
}

/* The game's axes have y and z the other way round from the World axes a loaded part lives in. */
static XYZ world_axes(XYZ v)
{
    XYZ swapped = {v.x, v.z, v.y};
    return swapped;
}

/*
 * A burn's state as a loaded part takes it: on the World axes, about the main body at the World
 * origin. `back` is the state about its own body `seconds` before the seed, and that body is
 * carried back over those seconds under the acceleration it has about the main body.
 */
__attribute__((visibility("default")))
QP gonogo_world_seed(QP back, QP parent_about_main, XYZ parent_acceleration, double seconds)
{
    double half_square = seconds * seconds / 2;
    XYZ q = {back.q.x + parent_about_main.q.x - (seconds * parent_about_main.p.x) + (half_square * parent_acceleration.x),
             back.q.y + parent_about_main.q.y - (seconds * parent_about_main.p.y) + (half_square * parent_acceleration.y),
             back.q.z + parent_about_main.q.z - (seconds * parent_about_main.p.z) + (half_square * parent_acceleration.z)};
    XYZ p = {back.p.x + parent_about_main.p.x - (seconds * parent_acceleration.x),
             back.p.y + parent_about_main.p.y - (seconds * parent_acceleration.y),
             back.p.z + parent_about_main.p.z - (seconds * parent_acceleration.z)};
    QP world = {world_axes(q), world_axes(p)};
    return world;
}

/*
 * Keeps every craft still being read, so the next collection keeps them. A burn's craft is
 * kept as loaded with its one part at the mass it has at `now`, and pushed by its window's
 * force when `push` is set and its burn has begun.
 */
static void keep_all(Copy *copy, Batched *seeds, int n, double now, double step, bool push, BodyKey main)
{
    void *plugin = copy->plugin;
    bool inserted = false;
    QP at_origin = {{0, 0, 0}, {0, 0, 0}};
    XYZ zero = {0, 0, 0};
    XYZ unit_inertia = {1, 1, 1};
    WXYZ identity = {1, 0, 0, 0};
    for (int j = 0; j < n; j++) {
        Batched *b = &seeds[j];
        if (!b->inserted || b->done) {
            continue;
        }
        BodyKey parent = body_key(copy, b->parent);
        if (b->windows == 0) {
            copy->keep_vessel(plugin, b->guid, "gonogo seed", parent, false, &inserted);
            continue;
        }
        const double *w = window_at(b, now);
        double mass = w[4] - (w[5] / 1000.0) * (now - w[0]);
        if (!(mass > 0.0)) {
            mass = w[4];
        }
        copy->keep_vessel(plugin, b->guid, "gonogo burn", parent, true, &inserted);
        copy->keep_loaded_part(plugin, b->part, "gonogo burn", mass, zero, unit_inertia, identity, false, b->guid,
                               main, at_origin, at_origin, identity, zero, step);
        if (push && now >= b->seed_ut - 1e-9) {
            XYZ force = {w[1], w[2], w[3]};
            copy->apply_force(plugin, b->part, world_axes(force));
        }
    }
}

static void collect(Copy *copy, double step)
{
    void *collided = NULL;
    copy->prepare_collisions(copy->plugin);
    copy->free_vessels(copy->plugin, step);
    copy->catch_up(copy->plugin, &collided);
    if (collided != NULL) {
        copy->delete_iterator(&collided);
    }
}

/*
 * A pass with burns in it, in the order the game's adapter steps a loaded craft: every craft
 * kept, a burn's craft pushed, the vessels collected, then time advanced and lagging vessels
 * caught up. A burn's craft is a loaded vessel of one part, inserted at the instant its burn
 * begins: the copy takes a loaded part's state as true one step before the current instant and
 * carries it, unpushed, to the current one, so the part is given its state one step back. Its state
 * and force go in on the World axes, about the main body, which sits at the World origin.
 */
static void fly_with_burns(Copy *copy, Batched *seeds, int n, Event *events, size_t total, double rotation, int main_body)
{
    void *plugin = copy->plugin;
    bool inserted = false;
    QP at_origin = {{0, 0, 0}, {0, 0, 0}};
    XYZ zero = {0, 0, 0};
    XYZ unit_inertia = {1, 1, 1};
    WXYZ identity = {1, 0, 0, 0};
    BodyKey main = body_key(copy, main_body);
    for (size_t at = 0; at < total; at++) {
        Batched *b = &seeds[events[at].seed];
        int k = events[at].k;
        double now = copy->current_time(plugin);
        if (events[at].ut > now) {
            double step = events[at].ut - now;
            keep_all(copy, seeds, n, now, step, true, main);
            copy->prepare_collisions(plugin);
            copy->free_vessels(plugin, step);
            copy->advance(plugin, events[at].ut, rotation);
            void *collided = NULL;
            copy->catch_up(plugin, &collided);
            if (collided != NULL) {
                copy->delete_iterator(&collided);
            }
        }
        if (k == -2) {
            continue;
        }
        if (k == -1) {
            b->part = (uint32_t)++copy->vessels;
            snprintf(b->guid, sizeof b->guid, "00000000-0000-0000-0000-%012d", copy->vessels);
            BodyKey parent = body_key(copy, b->parent);
            double delta = b->first_step;
            QP back = before(b->seed, b->mu, delta);
            QP world = gonogo_world_seed(back, b->parent_about_main, b->parent_acceleration, delta);
            copy->keep_vessel(plugin, b->guid, "gonogo burn", parent, true, &inserted);
            copy->keep_loaded_part(plugin, b->part, "gonogo burn", b->window[4], zero, unit_inertia, identity, false,
                                   b->guid, main, at_origin, world, identity, zero, delta);
            b->inserted = true;
            keep_all(copy, seeds, n, copy->current_time(plugin), b->first_step, false, main);
            collect(copy, b->first_step);
            continue;
        }
        if (k == 0 && b->windows == 0) {
            snprintf(b->guid, sizeof b->guid, "00000000-0000-0000-0000-%012d", ++copy->vessels);
            copy->keep_vessel(plugin, b->guid, "gonogo seed", body_key(copy, b->parent), false, &inserted);
            copy->insert_part(plugin, (uint32_t)copy->vessels, "gonogo seed", b->guid, b->seed);
            b->inserted = true;
            keep_all(copy, seeds, n, copy->current_time(plugin), 0.02, false, main);
            collect(copy, 0.02);
        }
        QP state = k == 0 && b->centre == b->parent
            ? b->seed
            : copy->vessel_from_parent(plugin, body_key(copy, b->centre), b->guid);
        Point p = {copy->current_time(plugin), state.q.x, state.q.y, state.q.z, state.p.x, state.p.y, state.p.z};
        b->points[k] = p;
        if (k == b->count - 1) {
            b->done = true;
        }
    }
}

/* Frees a batch and what a pass over it allocated, whether the pass finished or was jumped out of. */
static void free_batch(Batched *seeds, int n, Event *events)
{
    for (int i = 0; i < n; i++) {
        free(seeds[i].points);
        free(seeds[i].window);
    }
    free(events);
    free(seeds);
}

/*
 * Several seeds in one forward pass. Each seed's craft is put into the copy's plugin as
 * the pass reaches its instant, every craft still being read is kept at every step, and
 * each point is read relative to the body its seed names. Principia's vessels pull on
 * nothing, so a craft added costs its own reads and no more.
 */
static char *propagate_batch(Copy *copy, Batched *seeds, int n, double rotation, int main_body, Event *volatile *owned)
{
    void *plugin = copy->plugin;
    if (main_body >= 0) {
        copy->set_main_body(plugin, body_key(copy, main_body));
    }
    bool burning = false;
    size_t total = 0;
    for (int i = 0; i < n; i++) {
        Batched *b = &seeds[i];
        if (b->windows == 0) {
            total += (size_t)b->count;
            continue;
        }
        if (copy->apply_force == NULL || copy->keep_loaded_part == NULL) {
            b->refused = "This Principia build cannot push a craft, so it cannot fly a burn";
        } else if (main_body < 0 || (b->parent != main_body && !b->parent_placed)) {
            b->refused = "Principia flies a burn here only about the body the game's frame is centred on";
        }
        if (b->refused != NULL) {
            b->done = true;
            continue;
        }
        burning = true;
        b->first_step = fmin(BURN_STEP, b->to_ut - b->seed_ut);
        total += (size_t)b->count + 1 + (size_t)ceil((b->to_ut - b->seed_ut) / BURN_STEP) + (size_t)b->windows;
    }
    Event *events = malloc(sizeof(Event) * (total > 0 ? total : 1));
    *owned = events;
    size_t e = 0;
    for (int i = 0; i < n; i++) {
        Batched *b = &seeds[i];
        b->points = malloc(sizeof(Point) * (size_t)b->count);
        if (b->refused != NULL) {
            continue;
        }
        if (b->windows > 0) {
            Event in = {b->seed_ut, i, -1};
            events[e++] = in;
            for (double t = b->seed_ut + BURN_STEP; t < b->to_ut - 1e-6; t += BURN_STEP) {
                Event step = {t, i, -2};
                events[e++] = step;
            }
            for (int w = 1; w < b->windows; w++) {
                Event edge = {b->window[w * WINDOW_FIELDS], i, -2};
                events[e++] = edge;
            }
        }
        for (int k = 0; k < b->count; k++) {
            double ut = k == b->count - 1
                ? b->to_ut
                : b->seed_ut + ((b->to_ut - b->seed_ut) * k) / (b->count - 1);
            Event ev = {ut, i, k};
            events[e++] = ev;
        }
    }
    total = e;
    qsort(events, total, sizeof(Event), by_moment);

    bool inserted = false;
    if (burning) {
        fly_with_burns(copy, seeds, n, events, total, rotation, main_body);
        total = 0;
    }
    for (size_t at = 0; at < total; at++) {
        Batched *b = &seeds[events[at].seed];
        int k = events[at].k;
        if (events[at].ut > copy->current_time(plugin)) {
            copy->advance(plugin, events[at].ut, rotation);
        }
        if (k == 0) {
            snprintf(b->guid, sizeof b->guid, "00000000-0000-0000-0000-%012d", ++copy->vessels);
            copy->keep_vessel(plugin, b->guid, "gonogo seed", body_key(copy, b->parent), false, &inserted);
            copy->insert_part(plugin, (uint32_t)copy->vessels, "gonogo seed", b->guid, b->seed);
            b->inserted = true;
        }
        for (int j = 0; j < n; j++) {
            if (seeds[j].inserted && !seeds[j].done) {
                copy->keep_vessel(plugin, seeds[j].guid, "gonogo seed", body_key(copy, seeds[j].parent), false, &inserted);
            }
        }
        copy->prepare_collisions(plugin);
        copy->free_vessels(plugin, 0.02);
        void *collided = NULL;
        copy->catch_up(plugin, &collided);
        if (collided != NULL) {
            copy->delete_iterator(&collided);
        }
        QP state = k == 0 && b->centre == b->parent
            ? b->seed
            : copy->vessel_from_parent(plugin, body_key(copy, b->centre), b->guid);
        Point p = {copy->current_time(plugin), state.q.x, state.q.y, state.q.z, state.p.x, state.p.y, state.p.z};
        b->points[k] = p;
        if (k == b->count - 1) {
            b->done = true;
        }
    }

    size_t capacity = 64;
    for (int i = 0; i < n; i++) {
        capacity += (size_t)seeds[i].count * 7 * 28 + 96;
    }
    char *reply = malloc(capacity);
    size_t out = (size_t)snprintf(reply, capacity, "{\"ok\": true, \"paths\": \"");
    for (int i = 0; i < n; i++) {
        Batched *b = &seeds[i];
        if (i > 0) {
            out += (size_t)snprintf(reply + out, capacity - out, "|");
        }
        if (b->refused != NULL) {
            out += (size_t)snprintf(reply + out, capacity - out, "!%s", b->refused);
            continue;
        }
        bool finite = true;
        for (int k = 0; k < b->count; k++) {
            if (!isfinite(b->points[k].x + b->points[k].y + b->points[k].z)) {
                finite = false;
            }
        }
        if (!finite) {
            out += (size_t)snprintf(reply + out, capacity - out, "!Principia returned a path with no numbers in it");
            continue;
        }
        out += (size_t)snprintf(reply + out, capacity - out, "%.17g#", b->points[b->count - 1].t);
        for (int k = 0; k < b->count; k++) {
            const Point *q = &b->points[k];
            out += (size_t)snprintf(reply + out, capacity - out, "%s%.17g,%.17g,%.17g,%.17g,%.17g,%.17g,%.17g",
                                    k == 0 ? "" : ";", q->t, q->x, q->y, q->z, q->vx, q->vy, q->vz);
        }
    }
    snprintf(reply + out, capacity - out, "\"}");
    return reply;
}

static pthread_mutex_t gate = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t changed = PTHREAD_COND_INITIALIZER;
static char *job;
static char *answer;
static bool thread_running;
static bool serving;
static Copy *current;
static uint64_t thread_generation;

/* A new inode each time: loading a path whose inode is still mapped would hand back that mapping. */
static bool write_private_file(const char *library, const char *directory, char *path, size_t capacity)
{
    static int counter;
    snprintf(path, capacity, "%s/gonogo-principia-%d-%d.so", directory, (int)getpid(), ++counter);
    int in = open(library, O_RDONLY);
    if (in < 0) {
        return false;
    }
    int out = open(path, O_WRONLY | O_CREAT | O_EXCL, 0700);
    if (out < 0) {
        close(in);
        return false;
    }
    enum { CHUNK = 1 << 20 };
    char *buffer = malloc(CHUNK);
    bool good = true;
    for (;;) {
        ssize_t got = read(in, buffer, CHUNK);
        if (got == 0) {
            break;
        }
        if (got < 0 || write(out, buffer, (size_t)got) != got) {
            good = false;
            break;
        }
    }
    free(buffer);
    close(in);
    close(out);
    if (!good) {
        unlink(path);
    }
    return good;
}

static Copy *open_copy(const char *library, const char *directory, const char **why)
{
    if (tracked_count >= MAX_TRACKED) {
        *why = "too many private copies of Principia are open";
        return NULL;
    }
    char path[4096];
    if (!write_private_file(library, directory, path, sizeof path)) {
        *why = "no room to make a private copy of Principia";
        return NULL;
    }
    Copy *copy = calloc(1, sizeof(Copy));
    copy->handle = dlopen(path, RTLD_NOW | RTLD_LOCAL | RTLD_DEEPBIND);
    unlink(path);
    if (copy->handle == NULL) {
        free(copy);
        *why = "the private copy of Principia could not be loaded";
        return NULL;
    }
    const char *missing = NULL;
    if (!bind_symbols(copy, &missing)) {
        dlclose(copy->handle);
        free(copy);
        *why = "this Principia build lacks a call the prediction needs";
        return NULL;
    }
    dlinfo(copy->handle, RTLD_DI_LINKMAP, (void *)&copy->map);
    tracked[tracked_count] = copy->map;
    tracked_copy[tracked_count] = copy;
    tracked_count++;
    copy->suppress(3);
    copy->stderr_logging(3);
    return copy;
}

static __thread uint64_t my_generation;

/* The stuck-thread case below moves on without this thread, so only the live thread may change `current`. */
static void set_current(Copy *copy)
{
    if (my_generation == thread_generation) {
        current = copy;
    }
}

/* What a request says when it asks only about the machine, answered from the player's own loaded copy. */
static char *cpu_flags(const char *library)
{
    void *loaded = dlopen(library, RTLD_NOW | RTLD_NOLOAD);
    if (loaded == NULL) {
        return refusal("the build is not loaded");
    }
    void (*flags)(bool *, bool *) = NULL;
    *(void **)&flags = dlsym(loaded, "principia__GetCPUIDFeatureFlags");
    bool has_avx = false;
    bool has_fma = false;
    if (flags != NULL) {
        flags(&has_avx, &has_fma);
    }
    dlclose(loaded);
    if (flags == NULL) {
        return refusal("the build does not report its CPU flags");
    }
    char *reply = malloc(64);
    sprintf(reply, "{\"ok\": true, \"hasFma\": %s}", has_fma ? "true" : "false");
    return reply;
}

/*
 * Diagnostic. Where this copy's plugin puts each named body at an instant, about its
 * parent, to set beside where the game's plugin puts it. First line: D, library,
 * directory, UT, comma-separated body indices, then the game's rotation and main body at
 * that UT. The rest is the system.
 */
/* A rotation field from a request, in degrees, or the fallback when the field is absent or not a number. */
static double given_rotation(const char *field, double fallback)
{
    if (field == NULL) {
        return fallback;
    }
    char *end = NULL;
    double value = strtod(field, &end);
    return end == field || !isfinite(value) ? fallback : value;
}

static char *body_states(const char *library, const char *directory, double ut, char *indices, const char *given,
                         const char *given_body, const char *system)
{
    const char *why = NULL;
    const char *end_of_first = strchr(system, '\n');
    const char *last_tab = end_of_first;
    while (last_tab != NULL && last_tab > system && *last_tab != '\t') {
        last_tab--;
    }
    double rotation = given_rotation(given, last_tab == NULL ? 0.0 : strtod(last_tab + 1, NULL));
    int main_body = given_body == NULL ? -1 : (int)strtod(given_body, NULL);
    Copy *volatile copy = current;
    if (sigsetjmp(recover, 1) != 0) {
        set_current(NULL);
        return caught("a fatal check in the private copy was caught during a diagnostic");
    }
    in_call = 1;
    if (copy != NULL && copy->plugin != NULL
        && (strcmp(copy->system, system) != 0 || ut <= copy->current_time(copy->plugin))) {
        copy->delete_plugin(&copy->plugin);
        copy->plugin = NULL;
        free(copy->system);
        copy->system = NULL;
        restarts++;
    }
    if (copy == NULL) {
        in_call = 0;
        copy = open_copy(library, directory, &why);
        if (copy == NULL) {
            return refusal(why);
        }
        set_current(copy);
        in_call = 1;
    }
    if (copy->plugin == NULL) {
        copy->system = strdup(system);
        char *working = strdup(system);
        build_plugin(copy, working, rotation);
        free(working);
    }
    if (ut > copy->current_time(copy->plugin)) {
        copy->advance(copy->plugin, ut, rotation);
    }
    if (main_body >= 0) {
        copy->set_main_body(copy->plugin, body_key(copy, main_body));
    }
    size_t capacity = 8192;
    char *reply = malloc(capacity);
    size_t at = (size_t)snprintf(reply, capacity, "{\"ok\": true, \"reachedUt\": %.17g, \"points\": \"", copy->current_time(copy->plugin));
    bool first = true;
    for (char *index = strtok(indices, ","); index != NULL; index = strtok(NULL, ",")) {
        QP state = copy->celestial_from_parent(copy->plugin, body_key(copy, (int)strtod(index, NULL)));
        at += (size_t)snprintf(reply + at, capacity - at, "%s%s,%.17g,%.17g,%.17g,%.17g,%.17g,%.17g", first ? "" : ";", index,
                               state.q.x, state.q.y, state.q.z, state.p.x, state.p.y, state.p.z);
        first = false;
    }
    snprintf(reply + at, capacity - at, "\"}");
    in_call = 0;
    return reply;
}

/*
 * A batch. First line, tab separated: B, library, directory, the game's rotation at the
 * earliest seed in degrees and its main body's index (each a dash when unknown), and the
 * number of seeds. Then one line per seed, tab separated: seed UT, parent, six state
 * numbers, end UT, points, and the body the points are read about, then for a burn its
 * windows: each its start UT, force on the state's axes in kN, mass in t and mass flow in
 * kg/s, by commas, the windows by semicolons; and the gravitational parameter of the body its
 * state is about. The rest is the system. The seeds come in rising seed UT.
 */
static char *serve_batch(char **f, int n, char *rest)
{
    (void)n;
    const char *library = f[1];
    const char *directory = f[2];
    int count = (int)strtod(f[5], NULL);
    if (count <= 0 || count > 4096) {
        return refusal("the batch could not be read");
    }
    Batched *volatile seeds = calloc((size_t)count, sizeof(Batched));
    char *cursor = rest;
    for (int i = 0; i < count; i++) {
        char *end = strchr(cursor, '\n');
        if (end == NULL) {
            free_batch(seeds, count, NULL);
            return refusal("the batch could not be read");
        }
        *end = '\0';
        char *g[16] = {0};
        if (split(cursor, g, 16) < 11) {
            free_batch(seeds, count, NULL);
            return refusal("the batch could not be read");
        }
        Batched *b = &seeds[i];
        b->seed_ut = strtod(g[0], NULL);
        b->parent = (int)strtod(g[1], NULL);
        QP state = {{strtod(g[2], NULL), strtod(g[3], NULL), strtod(g[4], NULL)},
                    {strtod(g[5], NULL), strtod(g[6], NULL), strtod(g[7], NULL)}};
        b->seed = state;
        b->to_ut = strtod(g[8], NULL);
        b->count = (int)strtod(g[9], NULL);
        if (b->count < 2) {
            b->count = 2;
        }
        b->centre = (int)strtod(g[10], NULL);
        /*
         * An optional twelfth field holds a burn's windows, each six numbers by commas, separated
         * by semicolons, and a thirteenth the gravitational parameter of the body its state is about.
         */
        if (g[11] != NULL) {
            b->mu = g[12] != NULL ? strtod(g[12], NULL) : 0.0;
            int windows = 1;
            for (const char *c = g[11]; *c != '\0'; c++) {
                windows += *c == ';';
            }
            b->window = calloc((size_t)windows * WINDOW_FIELDS, sizeof(double));
            char *number = g[11];
            for (int w = 0; w < windows * WINDOW_FIELDS; w++) {
                char *after = NULL;
                b->window[w] = strtod(number, &after);
                if (after == number || (*after != ',' && *after != ';' && *after != '\0')) {
                    free_batch(seeds, count, NULL);
                    return refusal("the batch could not be read");
                }
                number = *after == '\0' ? after : after + 1;
            }
            b->windows = windows;
            if (!(b->window[0] <= b->seed_ut + 1e-6) || !(b->to_ut > b->seed_ut) || !(b->mu > 0.0)) {
                free_batch(seeds, count, NULL);
                return refusal("a burn's windows have to start where its state does");
            }
            /* An optional fourteenth field: where the state's body is about the main body and its acceleration there, nine numbers by commas. */
            if (g[13] != NULL) {
                double place[9];
                char *number = g[13];
                bool read = true;
                for (int w = 0; w < 9 && read; w++) {
                    char *after = NULL;
                    place[w] = strtod(number, &after);
                    read = after != number && isfinite(place[w]) && (w == 8 ? *after == '\0' : *after == ',');
                    number = after + 1;
                }
                if (!read) {
                    free_batch(seeds, count, NULL);
                    return refusal("the batch could not be read");
                }
                QP placed = {{place[0], place[1], place[2]}, {place[3], place[4], place[5]}};
                XYZ pulled = {place[6], place[7], place[8]};
                b->parent_about_main = placed;
                b->parent_acceleration = pulled;
                b->parent_placed = true;
            }
        }
        cursor = end + 1;
    }
    /* A burn's craft goes in a step before its state's instant, so the pass starts there. */
    volatile double earliest = seeds[0].seed_ut;
    for (int i = 0; i < count; i++) {
        double from = seeds[i].seed_ut;
        earliest = fmin(earliest, from);
    }
    const char *system = cursor;
    const char *end_of_first = strchr(system, '\n');
    const char *last_tab = end_of_first;
    while (last_tab != NULL && last_tab > system && *last_tab != '\t') {
        last_tab--;
    }
    volatile double rotation = given_rotation(f[3], last_tab == NULL ? 0.0 : strtod(last_tab + 1, NULL));
    volatile int main_body = f[4] != NULL && f[4][0] != '-' ? (int)strtod(f[4], NULL) : -1;
    const char *why = NULL;

    Event *volatile events = NULL;
    Copy *volatile copy = current;
    if (sigsetjmp(recover, 1) == 0) {
        in_call = 1;
        if (copy != NULL && copy->plugin != NULL
            && (strcmp(copy->system, system) != 0 || earliest <= copy->current_time(copy->plugin))) {
            /* As for one seed: the plugin only moves forward, so a batch from behind it rebuilds it. */
            copy->delete_plugin(&copy->plugin);
            copy->plugin = NULL;
            free(copy->system);
            copy->system = NULL;
            restarts++;
        }
        if (copy == NULL) {
            in_call = 0;
            copy = open_copy(library, directory, &why);
            if (copy == NULL) {
                free_batch(seeds, count, NULL);
                return refusal(why);
            }
            set_current(copy);
            in_call = 1;
        }
        if (copy->plugin == NULL) {
            copy->system = strdup(system);
            char *working = strdup(system);
            build_plugin(copy, working, rotation);
            free(working);
        }
        char *reply = propagate_batch(copy, seeds, count, rotation, main_body, &events);
        in_call = 0;
        free_batch(seeds, count, events);
        return reply;
    }
    free_batch(seeds, count, events);
    set_current(NULL);
    return caught("a fatal check in the private copy was caught, and it has been set aside");
}

/*
 * First line, tab separated: P, library, seed UT, parent, six state numbers, end UT,
 * max points, a directory for the private file, then the game's rotation at the seed UT
 * in degrees and its main body's index, each a dash when unknown. The rest is the system.
 * Or F, library: the CPU flags. Or X, library, directory: force a fatal check, so
 * recovery can be shown working in the real game.
 */
static char *serve(char *request)
{
    char *newline = strchr(request, '\n');
    if (newline != NULL) {
        *newline = '\0';
    }
    char *f[16] = {0};
    int n = split(request, f, 16);
    const char *why = NULL;

    if (n >= 2 && f[0] != NULL && f[0][0] == 'F') {
        return cpu_flags(f[1]);
    }

    if (n >= 3 && f[0] != NULL && f[0][0] == 'X') {
        Copy *volatile copy = current;
        if (copy == NULL) {
            copy = open_copy(f[1], f[2], &why);
            if (copy == NULL) {
                return refusal(why);
            }
            set_current(copy);
        }
        if (sigsetjmp(recover, 1) == 0) {
            in_call = 1;
            copy->current_time(NULL);
            in_call = 0;
            return refusal("the forced check did not fire");
        }
        set_current(NULL);
        return caught("a fatal check in the private copy was caught");
    }

    if (n >= 5 && newline != NULL && f[0] != NULL && f[0][0] == 'D') {
        return body_states(f[1], f[2], strtod(f[3], NULL), f[4], n >= 6 ? f[5] : NULL, n >= 7 ? f[6] : NULL, newline + 1);
    }

    if (n >= 6 && newline != NULL && f[0] != NULL && f[0][0] == 'B') {
        return serve_batch(f, n, newline + 1);
    }

    if (newline == NULL || n < 13 || f[0] == NULL || f[0][0] != 'P') {
        return refusal("the request could not be read");
    }
    const char *library = f[1];
    double seed_ut = strtod(f[2], NULL);
    int parent = (int)strtod(f[3], NULL);
    QP seed = {{strtod(f[4], NULL), strtod(f[5], NULL), strtod(f[6], NULL)},
               {strtod(f[7], NULL), strtod(f[8], NULL), strtod(f[9], NULL)}};
    double to_ut = strtod(f[10], NULL);
    int max_points = (int)strtod(f[11], NULL);
    const char *directory = f[12];
    const char *system = newline + 1;
    /* The system's first line ends with the rotation the plugin was made with, used when the request gives none. */
    const char *end_of_first = strchr(system, '\n');
    const char *last_tab = end_of_first == NULL ? NULL : end_of_first;
    while (last_tab != NULL && last_tab > system && *last_tab != '\t') {
        last_tab--;
    }
    volatile double rotation = last_tab == NULL ? 0.0 : strtod(last_tab + 1, NULL);
    /*
     * The game's frame turns with the main body below its rotating-frame threshold, so the
     * seed only means something at the rotation the game had at the seed's instant. The
     * whole path is read at that same rotation, so it stays in one frame.
     */
    if (n >= 14) {
        rotation = given_rotation(f[13], rotation);
    }
    volatile int main_body = n >= 15 && f[14] != NULL ? (int)strtod(f[14], NULL) : -1;

    Copy *volatile copy = current;
    if (sigsetjmp(recover, 1) == 0) {
        in_call = 1;
        if (copy != NULL && copy->plugin != NULL
            && (strcmp(copy->system, system) != 0 || seed_ut <= copy->current_time(copy->plugin))) {
            /*
             * A plugin only moves forward, and only one may exist in a copy at a time. A seed
             * at the plugin's own instant rebuilds it too, since the rotation can only be
             * changed by a step forward or a new plugin.
             */
            copy->delete_plugin(&copy->plugin);
            copy->plugin = NULL;
            free(copy->system);
            copy->system = NULL;
            restarts++;
        }
        if (copy == NULL) {
            in_call = 0;
            copy = open_copy(library, directory, &why);
            if (copy == NULL) {
                return refusal(why);
            }
            set_current(copy);
            in_call = 1;
        }
        if (copy->plugin == NULL) {
            copy->system = strdup(system);
            char *working = strdup(system);
            build_plugin(copy, working, rotation);
            /* The strings have been copied by now. */
            free(working);
        }
        char *reply = propagate(copy, seed_ut, parent, seed, to_ut, max_points, rotation, main_body);
        in_call = 0;
        return reply;
    }
    set_current(NULL);
    return caught("a fatal check in the private copy was caught, and it has been set aside");
}

typedef struct { uint64_t generation; } ThreadArgument;

static void *call_thread(void *argument)
{
    uint64_t generation = ((ThreadArgument *)argument)->generation;
    my_generation = generation;
    free(argument);
    locale_t c_locale = newlocale(LC_ALL_MASK, "C", (locale_t)0);
    uselocale(c_locale);
    pthread_mutex_lock(&gate);
    for (;;) {
        while (job == NULL) {
            if (thread_generation != generation) {
                pthread_mutex_unlock(&gate);
                return NULL;
            }
            pthread_cond_wait(&changed, &gate);
        }
        char *request = job;
        job = NULL;
        serving = true;
        pthread_mutex_unlock(&gate);
        capture_begin();
        char *reply = serve(request);
        free(capture_end());
        free(request);
        pthread_mutex_lock(&gate);
        if (thread_generation != generation) {
            /* Given up on while it was stuck: nobody is waiting for this. */
            free(reply);
            pthread_mutex_unlock(&gate);
            return NULL;
        }
        serving = false;
        answer = reply;
        pthread_cond_broadcast(&changed);
    }
}

static void start_thread_locked(void)
{
    ThreadArgument *argument = malloc(sizeof *argument);
    argument->generation = ++thread_generation;
    pthread_t thread;
    pthread_attr_t attributes;
    pthread_attr_init(&attributes);
    pthread_attr_setstacksize(&attributes, 16 * 1024 * 1024);
    pthread_create(&thread, &attributes, call_thread, argument);
    pthread_detach(thread);
    pthread_attr_destroy(&attributes);
    thread_running = true;
}

/*
 * Installs the signal handler, after the game's own are in place. Only the first call
 * does anything: a second would record this handler as the one before it, and a real
 * abort elsewhere in the process would then loop instead of ending.
 */
int gonogo_principia_init(void)
{
    static pthread_mutex_t once = PTHREAD_MUTEX_INITIALIZER;
    static bool done;
    pthread_mutex_lock(&once);
    if (done) {
        pthread_mutex_unlock(&once);
        return 0;
    }
    done = true;
    pthread_mutex_unlock(&once);
    void *warm[4];
    backtrace(warm, 4);
    struct sigaction action;
    memset(&action, 0, sizeof action);
    action.sa_sigaction = on_abort;
    action.sa_flags = SA_SIGINFO | SA_NODEFER;
    sigemptyset(&action.sa_mask);
    return sigaction(SIGABRT, &action, &previous_abort);
}

/*
 * One request, one reply, called from any one thread at a time. The reply is freed
 * with gonogo_principia_free. A copy that dies on one of its pool threads leaves the
 * call thread stuck in it, so the wait watches for that and moves to a new thread.
 */
char *gonogo_principia_exchange(const char *request, int timeout_seconds)
{
    pthread_mutex_lock(&gate);
    if (!thread_running) {
        start_thread_locked();
    }
    if (current != NULL && current->poisoned) {
        current = NULL;
    }
    job = strdup(request);
    answer = NULL;
    pthread_cond_broadcast(&changed);

    struct timespec deadline;
    clock_gettime(CLOCK_REALTIME, &deadline);
    time_t give_up = deadline.tv_sec + timeout_seconds;
    char *reply = NULL;
    while (answer == NULL) {
        clock_gettime(CLOCK_REALTIME, &deadline);
        bool poisoned = current != NULL && current->poisoned;
        if (poisoned || deadline.tv_sec >= give_up) {
            current = NULL;
            free(job);
            job = NULL;
            serving = false;
            start_thread_locked();
            reply = caught(poisoned
                ? "a fatal check on a thread of the private copy was caught, and it has been set aside"
                : "the private copy of Principia did not answer in time, and it has been set aside");
            break;
        }
        deadline.tv_sec += 1;
        pthread_cond_timedwait(&changed, &gate, &deadline);
    }
    if (reply == NULL) {
        reply = answer;
        answer = NULL;
    }
    pthread_mutex_unlock(&gate);
    return reply;
}

void gonogo_principia_free(char *reply)
{
    free(reply);
}

int gonogo_principia_restarts(void)
{
    return restarts;
}

#ifdef GONOGO_WORKER
/*
 * The same requests as a program of its own, for comparing the two routes: a length
 * line then that many bytes on stdin, one reply line on stdout. Nothing catches a fatal
 * check here, since it ends only this process.
 */
int main(void)
{
    uselocale(newlocale(LC_ALL_MASK, "C", (locale_t)0));
    char header[32];
    while (fgets(header, sizeof header, stdin) != NULL) {
        size_t length = (size_t)strtod(header, NULL);
        char *request = malloc(length + 1);
        if (fread(request, 1, length, stdin) != length) {
            free(request);
            return 0;
        }
        request[length] = '\0';
        char *reply = serve(request);
        free(request);
        fputs(reply, stdout);
        fputc('\n', stdout);
        fflush(stdout);
        free(reply);
    }
    return 0;
}
#endif

/* For a test: a fatal check on a thread that is not the call thread, with the copy's code on its stack. */
static void *check_off_thread(void *argument)
{
    Copy *copy = argument;
    copy->current_time(NULL);
    return NULL;
}

int gonogo_principia_force_check_off_thread(void)
{
    pthread_mutex_lock(&gate);
    Copy *copy = current;
    pthread_mutex_unlock(&gate);
    if (copy == NULL) {
        return -1;
    }
    pthread_t thread;
    pthread_create(&thread, NULL, check_off_thread, copy);
    pthread_detach(thread);
    return 0;
}
