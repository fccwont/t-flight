/* tflinux.c: everything the game asks Windows for, made for Linux (Debian 11 and newer). The C source which Rain Plus Plus writes is the same
   on both systems; rename.h leads the few names that Linux knows with another meaning to here.
   Window, keys, mouse and sound: SDL 2, looked for when the program starts. Letters: stb_truetype with the free fonts in native/data/fonts.
   Pictures: stb_image. */
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#include <arpa/inet.h>
#include <dirent.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <pthread.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <time.h>
#include <unistd.h>
#define SDL_MAIN_HANDLED
#include <SDL.h>
#define STB_TRUETYPE_IMPLEMENTATION
#define STBTT_STATIC
#include "stb_truetype.h"
#define STB_IMAGE_IMPLEMENTATION
#define STB_IMAGE_STATIC
#define STBI_ONLY_JPEG
#define STBI_ONLY_PNG
#include "stb_image.h"

/* ---- SDL 2, found while the program starts: without it there is a sentence that says what to install ---- */

#define ALL_SDL(X) X(SDL_InitSubSystem) X(SDL_GetError) X(SDL_SetHint) X(SDL_CreateWindow) X(SDL_DestroyWindow) X(SDL_GL_SetAttribute) \
    X(SDL_GL_CreateContext) X(SDL_GL_DeleteContext) X(SDL_GL_MakeCurrent) X(SDL_GL_SwapWindow) X(SDL_GL_SetSwapInterval) \
    X(SDL_GL_GetDrawableSize) X(SDL_GL_GetProcAddress) X(SDL_GetWindowSize) X(SDL_PollEvent) X(SDL_GetMouseState) X(SDL_SetRelativeMouseMode) \
    X(SDL_SetWindowFullscreen) X(SDL_RaiseWindow) X(SDL_ShowSimpleMessageBox) X(SDL_OpenAudioDevice) X(SDL_PauseAudioDevice) \
    X(SDL_CloseAudioDevice) X(SDL_LockAudioDevice) X(SDL_UnlockAudioDevice) X(SDL_CreateRGBSurfaceFrom) X(SDL_SetWindowIcon) X(SDL_FreeSurface) \
    X(SDL_MaximizeWindow) X(SDL_CreateSystemCursor) X(SDL_SetCursor) X(SDL_ShowCursor)
#define DECLARE(n) static __typeof__(&n) p_##n;
ALL_SDL(DECLARE)

static char err[2048];
const char *rpd_error(void) { return err; }
static const char *bad(const char *s) { snprintf(err, sizeof err, "%s", s); return err; }

static bool sdl(void) {
    static int state;                                                        /* 1 found, -1 not there */
    if (state) return state > 0;
    state = -1;
    const char *names[] = {"libSDL2-2.0.so.0", "libSDL2-2.0.so", "libSDL2.so"};
    void *l = NULL;
    for (int i = 0; i < 3 && !l; i++) l = dlopen(names[i], RTLD_NOW | RTLD_GLOBAL);
    if (!l) { bad("SDL2 bulunamadı. Şunu yaz: sudo apt install libsdl2-2.0-0"); return false; }
#define FIND(n) if (!(*(void **)&p_##n = dlsym(l, #n))) { bad("SDL2 çok eski (" #n " yok)."); return false; }
    ALL_SDL(FIND)
    state = 1;
    return true;
}

/* ---- places ---- */

static bool is_file(const char *p) { struct stat s; return !stat(p, &s) && S_ISREG(s.st_mode); }
/* The folder that holds "native": the word --root= or the one that is found from here. */
static const char *base(void) {
    static char at[3000];
    if (at[0]) return at;
    char words[8192];
    FILE *f = fopen("/proc/self/cmdline", "rb");
    size_t n = f ? fread(words, 1, sizeof words - 1, f) : 0;
    if (f) fclose(f);
    words[n] = 0;
    for (size_t i = 0; i < n; i += strlen(words + i) + 1)
        if (!strncmp(words + i, "--root=", 7)) { snprintf(at, sizeof at, "%s", words + i + 7); return at; }
    const char *tries[] = {"../..", ".", "..", "../../.."};
    char p[3100];
    for (int i = 0; i < 4; i++) {
        snprintf(p, sizeof p, "%s/native/data/aircraft/f22.json", tries[i]);
        if (is_file(p)) { strcpy(at, tries[i]); return at; }
    }
    strcpy(at, ".");
    return at;
}
/* Before anything else. Started with a double click the program stands in the home folder: it goes to its own one, where the data is. */
__attribute__((constructor)) static void prepare(void) {
    signal(SIGPIPE, SIG_IGN);
    const char *tries[] = {"../..", ".", "..", "../../.."};
    char p[3100];
    for (int i = 0; i < 4; i++) {
        snprintf(p, sizeof p, "%s/native/data/aircraft/f22.json", tries[i]);
        if (is_file(p)) return;
    }
    ssize_t n = readlink("/proc/self/exe", p, sizeof p - 1);
    if (n <= 0) return;
    p[n] = 0;
    char *slash = strrchr(p, '/');
    if (slash && slash != p) { *slash = 0; if (chdir(p)) return; }
}

/* ---- the window ---- */

static SDL_Window *win;
static SDL_GLContext gl;
static bool closed, focused = true, full, locked;
static bool down[256], hit[256], hit_new[256], held[4], click[4], click_new[4], let_go[256];
static double wheel, wheel_new, moved[2], moved_new[2], began, last_t, delta;
static int shown_w, shown_h, last_key;
static char typed[256][32];

static double now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (double)t.tv_sec + t.tv_nsec / 1e9;
}
static void size_of(int *w, int *h) {
    *w = *h = 0;
    if (win) p_SDL_GL_GetDrawableSize(win, w, h);
    if (*w < 1) *w = 1;
    if (*h < 1) *h = 1;
}
/* The picture of the program (native/data/fonts/icon.png). */
static void icon(void) {
    char p[3200];
    int w, h, n;
    snprintf(p, sizeof p, "%s/native/data/fonts/icon.png", base());
    unsigned char *d = stbi_load(p, &w, &h, &n, 4);
    if (!d) return;
    SDL_Surface *s = p_SDL_CreateRGBSurfaceFrom(d, w, h, 32, w * 4, 0xFF, 0xFF00, 0xFF0000, 0xFF000000);
    if (s) { p_SDL_SetWindowIcon(win, s); p_SDL_FreeSurface(s); }
    stbi_image_free(d);
}
const char *rpd_window(const char *title, int32_t w, int32_t h) {
    if (win) return bad("zaten bir pencere var");
    if (w < 1 || h < 1) return bad("pencere boyutu 0'dan büyük olmalı");
    if (!sdl()) return err;
    p_SDL_SetHint("SDL_APP_NAME", "T-Flight");
    p_SDL_SetHint("SDL_VIDEO_X11_WMCLASS", "t-flight");
    p_SDL_SetHint("SDL_VIDEO_MINIMIZE_ON_FOCUS_LOSS", "0");
    if (p_SDL_InitSubSystem(SDL_INIT_VIDEO)) { snprintf(err, sizeof err, "Pencere açılamadı: %s", p_SDL_GetError()); return err; }
    /* The same as on Windows: all functions, old and new, and smooth edges; what a driver does not have is left out step by step. */
    static const int kinds[][3] = {{4, 6, SDL_GL_CONTEXT_PROFILE_COMPATIBILITY}, {4, 6, SDL_GL_CONTEXT_PROFILE_CORE}, {4, 5, SDL_GL_CONTEXT_PROFILE_COMPATIBILITY}, {4, 5, SDL_GL_CONTEXT_PROFILE_CORE}};
    for (int k = 0; k < 8 && !gl; k++) {
        const int *c = kinds[k / 2];
        p_SDL_GL_SetAttribute(SDL_GL_RED_SIZE, 8);
        p_SDL_GL_SetAttribute(SDL_GL_GREEN_SIZE, 8);
        p_SDL_GL_SetAttribute(SDL_GL_BLUE_SIZE, 8);
        p_SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, 24);
        p_SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
        p_SDL_GL_SetAttribute(SDL_GL_MULTISAMPLEBUFFERS, k % 2 ? 0 : 1);
        p_SDL_GL_SetAttribute(SDL_GL_MULTISAMPLESAMPLES, k % 2 ? 0 : 4);
        p_SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, c[0]);
        p_SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, c[1]);
        p_SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, c[2]);
        win = p_SDL_CreateWindow(title, SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED, w, h, SDL_WINDOW_OPENGL | SDL_WINDOW_RESIZABLE | SDL_WINDOW_ALLOW_HIGHDPI);
        if (win) gl = p_SDL_GL_CreateContext(win);
        if (win && !gl) { p_SDL_DestroyWindow(win); win = NULL; }
    }
    if (!gl) {
        snprintf(err, sizeof err, "Bu bilgisayarda OpenGL 4.6 açılamadı (%s). Ekran kartı sürücüsünü güncelle; Mesa için: sudo apt install libgl1-mesa-dri", p_SDL_GetError());
        return err;
    }
    p_SDL_GL_MakeCurrent(win, gl);
    p_SDL_GL_SetSwapInterval(1);
    icon();
    p_SDL_RaiseWindow(win);
    closed = false;
    shown_w = 0;
    began = last_t = now();
    if (getenv("TF_SAY")) {
        const unsigned char *(*text)(unsigned) = (const unsigned char *(*)(unsigned))p_SDL_GL_GetProcAddress("glGetString");
        if (text) fprintf(stderr, "OpenGL: %s, %s\n", text(0x1F01), text(0x1F02));
    }
    return NULL;
}
const char *rpd_raw(const char *title, int32_t w, int32_t h, bool opengl) { return opengl ? rpd_window(title, w, h) : bad("Vulkan penceresi Linux'ta henüz yok"); }
void *rpd_handle(int32_t i) { return NULL; }
void rpd_lock(bool on) {
    if (on == locked || !win) return;
    locked = on;
    moved[0] = moved[1] = moved_new[0] = moved_new[1] = 0;
    p_SDL_SetRelativeMouseMode(on ? SDL_TRUE : SDL_FALSE);
}
void rpd_full(bool on) {
    if (!win || on == full) return;
    full = on;
    p_SDL_SetWindowFullscreen(win, on ? SDL_WINDOW_FULLSCREEN_DESKTOP : 0);
}
void rpd_close(void) {
    if (!win) return;
    rpd_lock(false);
    p_SDL_GL_MakeCurrent(win, NULL);
    p_SDL_GL_DeleteContext(gl);
    p_SDL_DestroyWindow(win);
    gl = NULL;
    win = NULL;
    closed = true;
}

/* The number Windows has for a key: letters by what is printed on them, everything else by its place. */
static int key_of(SDL_Keysym s) {
    if (s.sym >= 'a' && s.sym <= 'z') return s.sym - 32;
    if (s.sym == 0x131) return 'I';
    if (s.sym >= '0' && s.sym <= '9' && s.scancode >= SDL_SCANCODE_1 && s.scancode <= SDL_SCANCODE_0) return s.sym;
    SDL_Scancode c = s.scancode;
    if (c >= SDL_SCANCODE_1 && c <= SDL_SCANCODE_9) return '1' + (c - SDL_SCANCODE_1);
    if (c == SDL_SCANCODE_0) return '0';
    if (c >= SDL_SCANCODE_F1 && c <= SDL_SCANCODE_F12) return 0x70 + (c - SDL_SCANCODE_F1);
    if (c >= SDL_SCANCODE_KP_1 && c <= SDL_SCANCODE_KP_9) return 0x61 + (c - SDL_SCANCODE_KP_1);
    switch (c) {
    case SDL_SCANCODE_LEFT: return 0x25;
    case SDL_SCANCODE_UP: return 0x26;
    case SDL_SCANCODE_RIGHT: return 0x27;
    case SDL_SCANCODE_DOWN: return 0x28;
    case SDL_SCANCODE_SPACE: return 0x20;
    case SDL_SCANCODE_RETURN: case SDL_SCANCODE_KP_ENTER: return 0x0D;
    case SDL_SCANCODE_ESCAPE: return 0x1B;
    case SDL_SCANCODE_LSHIFT: case SDL_SCANCODE_RSHIFT: return 0x10;
    case SDL_SCANCODE_LCTRL: case SDL_SCANCODE_RCTRL: return 0x11;
    case SDL_SCANCODE_LALT: case SDL_SCANCODE_RALT: return 0x12;
    case SDL_SCANCODE_CAPSLOCK: return 0x14;
    case SDL_SCANCODE_TAB: return 0x09;
    case SDL_SCANCODE_BACKSPACE: return 0x08;
    case SDL_SCANCODE_INSERT: return 0x2D;
    case SDL_SCANCODE_DELETE: return 0x2E;
    case SDL_SCANCODE_HOME: return 0x24;
    case SDL_SCANCODE_END: return 0x23;
    case SDL_SCANCODE_PAGEUP: return 0x21;
    case SDL_SCANCODE_PAGEDOWN: return 0x22;
    case SDL_SCANCODE_KP_0: return 0x60;
    case SDL_SCANCODE_KP_MULTIPLY: return 0x6A;
    case SDL_SCANCODE_KP_PLUS: return 0x6B;
    case SDL_SCANCODE_KP_MINUS: return 0x6D;
    case SDL_SCANCODE_KP_PERIOD: case SDL_SCANCODE_KP_COMMA: return 0x6E;
    case SDL_SCANCODE_KP_DIVIDE: return 0x6F;
    case SDL_SCANCODE_SEMICOLON: return 0xBA;
    case SDL_SCANCODE_EQUALS: return 0xBB;
    case SDL_SCANCODE_COMMA: return 0xBC;
    case SDL_SCANCODE_MINUS: return 0xBD;
    case SDL_SCANCODE_PERIOD: return 0xBE;
    case SDL_SCANCODE_SLASH: return 0xBF;
    case SDL_SCANCODE_GRAVE: return 0xC0;
    case SDL_SCANCODE_LEFTBRACKET: return 0xDB;
    case SDL_SCANCODE_BACKSLASH: case SDL_SCANCODE_NONUSHASH: return 0xDC;
    case SDL_SCANCODE_RIGHTBRACKET: return 0xDD;
    case SDL_SCANCODE_APOSTROPHE: return 0xDE;
    case SDL_SCANCODE_NONUSBACKSLASH: return 0xE2;
    default: break;
    }
    if (c >= SDL_SCANCODE_A && c <= SDL_SCANCODE_Z) return 'A' + (c - SDL_SCANCODE_A); /* (a keyboard with other letters) */
    return 0;
}
static int button_of(int b) { return b == SDL_BUTTON_LEFT ? 1 : b == SDL_BUTTON_RIGHT ? 2 : b == SDL_BUTTON_MIDDLE ? 3 : 0; }
/* A key pressed and let go between two pictures stays down for one picture, so that nobody misses it. */
static void pump(void) {
    static bool spare;
    bool turned = false;
    SDL_Event e;
    for (int i = 0; i < 256; i++) if (let_go[i]) down[i] = let_go[i] = false;
    while (p_SDL_PollEvent(&e)) {
        int k;
        switch (e.type) {
        case SDL_QUIT: closed = true; break;
        case SDL_WINDOWEVENT:
            if (e.window.event == SDL_WINDOWEVENT_CLOSE) closed = true;
            if (e.window.event == SDL_WINDOWEVENT_FOCUS_GAINED) focused = true;
            if (e.window.event == SDL_WINDOWEVENT_FOCUS_LOST) { /* keys released while another window is in front would stay down */
                focused = false;
                memset(down, 0, sizeof down);
                memset(held, 0, sizeof held);
            }
            break;
        case SDL_KEYDOWN:
            k = key_of(e.key.keysym);
            last_key = k;
            if (!k) break;
            if (!e.key.repeat) { hit_new[k] = true; typed[k][0] = 0; }
            down[k] = true;
            let_go[k] = false;
            break;
        case SDL_KEYUP:
            k = key_of(e.key.keysym);
            if (k && hit_new[k]) let_go[k] = true;
            else if (k) down[k] = false;
            break;
        /* What no key of its own has written (a composed letter, an input method, a key without a Windows number) comes as
           key 0xE7 or 0xE8, taken in turns, so that every picture sees a new press. */
        case SDL_TEXTINPUT: {
            size_t n;
            if (!last_key && !turned) { spare = !spare; turned = true; }
            k = last_key ? last_key & 255 : 0xE7 + spare;
            if (!last_key) down[k] = let_go[k] = true;
            last_key = 0;
            n = strlen(typed[k]);
            snprintf(typed[k] + n, sizeof typed[0] - n, "%s", e.text.text);
            break;
        }
        case SDL_MOUSEBUTTONDOWN: k = button_of(e.button.button); if (k) held[k] = click_new[k] = true; break;
        case SDL_MOUSEBUTTONUP: k = button_of(e.button.button); if (k) held[k] = false; break;
        case SDL_MOUSEWHEEL: wheel_new += e.wheel.direction == SDL_MOUSEWHEEL_FLIPPED ? -e.wheel.y : e.wheel.y; break;
        case SDL_MOUSEMOTION: if (locked) { moved_new[0] += e.motion.xrel; moved_new[1] += e.motion.yrel; } break;
        }
    }
}
bool rpd_open(void) {
    if (!win) return false;
    if (shown_w) {
        p_SDL_GL_SwapWindow(win);
        delta = now() - last_t;
        if (delta < 0.004) usleep(4000); /* a card that does not wait for the screen would run the loop as fast as it can */
    }
    double t = now();
    delta = t - last_t;
    if (delta > 0.1) delta = 0.1;
    last_t = t;
    pump();
    if (closed) { rpd_close(); return false; }
    memcpy(hit, hit_new, sizeof hit);
    memcpy(click, click_new, sizeof click);
    memcpy(moved, moved_new, sizeof moved);
    memset(hit_new, 0, sizeof hit_new);
    memset(click_new, 0, sizeof click_new);
    memset(moved_new, 0, sizeof moved_new);
    wheel = wheel_new;
    wheel_new = 0;
    size_of(&shown_w, &shown_h);
    return true;
}
int32_t rpd_size(int32_t i) { int w, h; size_of(&w, &h); return i ? h : w; }
double rpd_time(int32_t i) { return i ? delta : win ? now() - began : 0; }
double rpd_mouse(int32_t i) {
    if (i == 2) return wheel;
    if (i > 2) return moved[i - 3];
    if (!win) return 0;
    int x = 0, y = 0, w = 1, h = 1, dw, dh;
    p_SDL_GetMouseState(&x, &y);
    p_SDL_GetWindowSize(win, &w, &h);
    size_of(&dw, &dh);
    return i ? (double)y * dh / (h > 0 ? h : 1) : (double)x * dw / (w > 0 ? w : 1);
}
bool rpd_button(int32_t b, bool n) { return b >= 1 && b <= 3 && (n ? click[b] : held[b]); }
int32_t rpd_key(const char *name, bool n) {
    static const struct { const char *n; int k; } all[] = {
        {"left", 0x25}, {"right", 0x27}, {"up", 0x26}, {"down", 0x28}, {"space", 0x20}, {" ", 0x20}, {"enter", 0x0D}, {"escape", 0x1B}, {"esc", 0x1B},
        {"shift", 0x10}, {"ctrl", 0x11}, {"alt", 0x12}, {"tab", 9}, {"backspace", 8}, {"delete", 0x2E}, {"home", 0x24}, {"end", 0x23}, {"pageup", 0x21}, {"pagedown", 0x22}};
    int k = 0;
    if (name) {
        for (size_t i = 0; i < sizeof all / sizeof *all; i++) if (!strcasecmp(name, all[i].n)) k = all[i].k;
        char c = name[0];
        if (!k && c && !name[1]) {
            if (c >= 'a' && c <= 'z') c -= 32;
            if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) k = c;
        }
        int f = !k && (c == 'f' || c == 'F') ? atoi(name + 1) : 0;
        if (f >= 1 && f <= 12) k = 0x70 + f - 1;
    }
    if (!k) { snprintf(err, sizeof err, "\"%s\" diye bir tuş yok", name ? name : "null"); return -1; }
    return n ? hit[k] : down[k];
}

/* ---- keys, windows and programs as user32 and kernel32 know them ---- */

int16_t GetAsyncKeyState(int32_t key) { return key > 0 && key < 256 && down[key] ? (int16_t)0x8000 : 0; }
int64_t GetForegroundWindow(void) { return focused ? 1 : 2; }
int32_t ShowWindow(int64_t window, int32_t how) { if (win && how == 3) p_SDL_MaximizeWindow(win); return 1; }
/* The shape of the pointer, by the numbers Windows has for them. */
void *LoadCursorW(void *module, int64_t name) {
    static const struct { int name; SDL_SystemCursor kind; } all[] = {{32512, SDL_SYSTEM_CURSOR_ARROW}, {32513, SDL_SYSTEM_CURSOR_IBEAM}, {32514, SDL_SYSTEM_CURSOR_WAIT},
        {32515, SDL_SYSTEM_CURSOR_CROSSHAIR}, {32642, SDL_SYSTEM_CURSOR_SIZENWSE}, {32643, SDL_SYSTEM_CURSOR_SIZENESW}, {32644, SDL_SYSTEM_CURSOR_SIZEWE},
        {32645, SDL_SYSTEM_CURSOR_SIZENS}, {32646, SDL_SYSTEM_CURSOR_SIZEALL}, {32649, SDL_SYSTEM_CURSOR_HAND}};
    for (size_t i = 0; i < sizeof all / sizeof *all; i++) if (all[i].name == name) return win ? p_SDL_CreateSystemCursor(all[i].kind) : NULL;
    return NULL;
}
void *SetCursor(void *shape) {
    static void *now = (void *)1;
    void *before = now;
    if (!win || shape == now) return before;
    now = shape;
    if (shape) p_SDL_SetCursor(shape);
    p_SDL_ShowCursor(shape ? SDL_ENABLE : SDL_DISABLE);
    return before;
}
uint64_t SetClassLongPtrW(void *window, int32_t what, void *value) { if (what == -12) SetCursor(value); return 0; }
/* 0x4A: are letters to have smooth edges? */
int32_t SystemParametersInfoW(uint32_t what, uint32_t a, void *b, uint32_t c) { if (what == 0x4A && b) *(int32_t *)b = 1; return 1; }
uint32_t GetWindowThreadProcessId(int64_t window, uint32_t *process) { if (process) *process = window == 1 ? (uint32_t)getpid() : 0; return 1; }
uint32_t GetCurrentProcessId(void) { return (uint32_t)getpid(); }
int32_t GetKeyboardState(uint8_t *keys) { for (int i = 0; i < 256; i++) keys[i] = down[i] ? 0x80 : 0; return 1; }
uint32_t MapVirtualKeyW(uint32_t code, uint32_t how) { return code; }

/* One letter of a text in UTF-8; moves on. */
static uint32_t letter_of(const char **s) {
    const uint8_t *p = (const uint8_t *)*s;
    uint32_t c = *p++;
    int more = c >= 0xF0 ? 3 : c >= 0xE0 ? 2 : c >= 0xC0 ? 1 : 0;
    if (more) c &= 0x3F >> more;
    while (more-- && (*p & 0xC0) == 0x80) c = c << 6 | (*p++ & 0x3F);
    *s = (const char *)p;
    return c;
}
/* What the last press of this key has written. */
int32_t ToUnicode(uint32_t key, uint32_t scan, uint8_t *keys, uint16_t *out, int32_t most, uint32_t flags) {
    if (key > 255) return 0;
    const char *s = typed[key];
    int n = 0;
    while (*s && n < most) { uint32_t c = letter_of(&s); if (c < 0x10000) out[n++] = (uint16_t)c; }
    typed[key][0] = 0;
    return n;
}
/* UTF-8 to UTF-16; n = -1: up to the end, which is written too. */
int32_t MultiByteToWideChar(uint32_t page, uint32_t how, const char *text, int32_t n, uint16_t *to, int32_t most) {
    const char *s = text ? text : "", *end = n < 0 ? s + strlen(s) + 1 : s + n;
    int k = 0;
    while (s < end) {
        uint32_t c = letter_of(&s);
        int units = c > 0xFFFF ? 2 : 1;
        if (most) {
            if (k + units > most) return 0;
            if (units == 1) to[k] = (uint16_t)c;
            else { to[k] = (uint16_t)(0xD800 + ((c - 0x10000) >> 10)); to[k + 1] = (uint16_t)(0xDC00 + ((c - 0x10000) & 0x3FF)); }
        }
        k += units;
    }
    return k;
}
static void narrow(const uint16_t *from, char *to, size_t room) {
    size_t n = 0;
    while (from && *from && n + 5 < room) {
        uint32_t c = *from++;
        if (c >= 0xD800 && c < 0xDC00 && *from >= 0xDC00) c = 0x10000 + ((c - 0xD800) << 10) + (*from++ - 0xDC00);
        if (c < 0x80) to[n++] = (char)c;
        else if (c < 0x800) { to[n++] = (char)(0xC0 | c >> 6); to[n++] = (char)(0x80 | (c & 63)); }
        else if (c < 0x10000) { to[n++] = (char)(0xE0 | c >> 12); to[n++] = (char)(0x80 | (c >> 6 & 63)); to[n++] = (char)(0x80 | (c & 63)); }
        else { to[n++] = (char)(0xF0 | c >> 18); to[n++] = (char)(0x80 | (c >> 12 & 63)); to[n++] = (char)(0x80 | (c >> 6 & 63)); to[n++] = (char)(0x80 | (c & 63)); }
    }
    to[n] = 0;
}
int32_t MessageBoxW(int64_t window, uint16_t *text, uint16_t *title, uint32_t kind) {
    char a[4000], b[200];
    narrow(text, a, sizeof a);
    narrow(title, b, sizeof b);
    fprintf(stderr, "%s: %s\n", b, a);
    if (sdl()) p_SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, b, a, NULL);
    return 1;
}
void ExitProcess(uint32_t code) { fflush(NULL); _exit((int)code); }
uint32_t GetModuleFileNameW(int64_t module, uint16_t *name, uint32_t room) {
    char p[4000];
    ssize_t n = readlink("/proc/self/exe", p, sizeof p - 1);
    p[n < 0 ? 0 : n] = 0;
    return (uint32_t)MultiByteToWideChar(65001, 0, p, -1, name, (int32_t)room);
}
/* The program once more (the only use the game has for it), with the same --root=. */
int64_t ShellExecuteW(int64_t window, uint16_t *verb, uint16_t *file, uint16_t *words, uint16_t *folder, int32_t show) {
    char p[4000], root[3100];
    narrow(file, p, sizeof p);
    snprintf(root, sizeof root, "--root=%s", base());
    char *a[] = {p, root, NULL};
    pid_t id = fork();
    if (id == 0) {
        setsid();
        for (int f = 3; f < 1024; f++) close(f);
        execv(p, a);
        _exit(127);
    }
    return id > 0 ? 33 : 0;
}
void GetSystemTimeAsFileTime(int64_t *t) {
    struct timespec s;
    clock_gettime(CLOCK_REALTIME, &s);
    *t = (s.tv_sec + INT64_C(11644473600)) * 10000000 + s.tv_nsec / 100;
}
uint32_t timeBeginPeriod(uint32_t ms) { return 0; }
/* What the program needs of the memory: the places 7 (now) and 8 (most) of the answer of Windows. */
int32_t K32GetProcessMemoryInfo(int64_t process, void *out, uint32_t size) {
    uint64_t *m = out;
    char line[200];
    FILE *f = fopen("/proc/self/status", "r");
    memset(out, 0, size);
    *(uint32_t *)out = size;
    while (f && fgets(line, sizeof line, f)) {
        unsigned long long k;
        if (sscanf(line, "VmRSS: %llu", &k) == 1) m[2] = m[7] = k * 1024;
        if (sscanf(line, "VmHWM: %llu", &k) == 1) m[1] = m[8] = k * 1024;
    }
    if (f) fclose(f);
    return 1;
}
/* The one function the game asks the driver for by hand, and the way it is called. */
static int64_t swap_interval(int64_t n, uint32_t b, int64_t c, int64_t d) { return win && !p_SDL_GL_SetSwapInterval((int)n); }
void *wglGetProcAddress(const char *name) { return !strcmp(name, "wglSwapIntervalEXT") ? (void *)swap_interval : sdl() ? p_SDL_GL_GetProcAddress(name) : NULL; }
int64_t CallWindowProcW(void *f, int64_t a, uint32_t b, int64_t c, int64_t d) { return ((int64_t(*)(int64_t, uint32_t, int64_t, int64_t))f)(a, b, c, d); }

/* ---- files ---- */

/* Windows does not care about large and small letters in names, Linux does: when a file is not there, the folders are looked through once.
   TF_SAY=1 tells which names were wrong. */
static bool meant(const char *path, char *to, size_t room) {
    if (strlen(path) + 1 > room) return false;
    strcpy(to, path);
    char *p = to;
    while (*p == '/') p++;
    for (;;) {
        char *slash = strchr(p, '/');
        if (slash) *slash = 0;
        struct stat s;
        bool good = *p == 0 || !stat(to, &s);
        if (!good) {
            char folder[4000];
            size_t n = (size_t)(p - to);
            if (n >= sizeof folder) return false;
            memcpy(folder, to, n);
            folder[n] = 0;
            DIR *d = opendir(n ? folder : ".");
            for (struct dirent *e; d && !good && (e = readdir(d));)
                if (!strcasecmp(e->d_name, p) && strlen(e->d_name) == strlen(p)) { strcpy(p, e->d_name); good = true; }
            if (d) closedir(d);
        }
        if (slash) *slash = '/';
        if (!good) return false;
        if (!slash) return true;
        p = slash + 1;
    }
}
void *tf_fopen(const char *path, const char *mode) {
    if (!path) return NULL;
    FILE *f = fopen(path, mode);
    if (!f && errno == ENOENT && mode[0] == 'r') {
        char other[4096];
        if (meant(path, other, sizeof other)) {
            if (getenv("TF_SAY")) fprintf(stderr, "another name on the disk: %s -> %s\n", path, other);
            f = fopen(other, mode);
        }
    }
    struct stat s;
    if (f && mode[0] == 'r' && (fstat(fileno(f), &s) || S_ISDIR(s.st_mode))) { fclose(f); f = NULL; } /* (a folder is no file) */
    return f;
}
int32_t _fseeki64(void *f, int64_t at, int32_t from) { return fseeko(f, at, from); }
int64_t _ftelli64(void *f) { return ftello(f); }
void *__acrt_iob_func(uint32_t n) { return n == 0 ? stdin : n == 1 ? stdout : stderr; }
/* -1 when nobody reads what is written: started from the menu of the desktop. */
int32_t _fileno(void *f) {
    int n = fileno(f);
    struct stat s, none;
    if (n < 0 || fstat(n, &s)) return -1;
    if (S_ISSOCK(s.st_mode) || (!stat("/dev/null", &none) && s.st_rdev == none.st_rdev && S_ISCHR(s.st_mode))) return -1;
    return n;
}
#define HAND 1000
int64_t CreateFileW(uint16_t *name, uint32_t access, uint32_t share, void *safety, uint32_t how, uint32_t flags, int64_t like) {
    char p[4096], other[4096];
    narrow(name, p, sizeof p);
    int f = open(p, O_RDONLY | O_CLOEXEC);
    if (f < 0 && meant(p, other, sizeof other)) f = open(other, O_RDONLY | O_CLOEXEC);
    return f < 0 ? -1 : f + HAND;
}
int64_t CreateFileMappingW(int64_t file, void *safety, uint32_t protect, uint32_t high, uint32_t low, uint16_t *name) { return file; }
void *MapViewOfFile(int64_t map, uint32_t access, uint32_t high, uint32_t low, uint64_t n) {
    struct stat s;
    int f = (int)map - HAND;
    if (fstat(f, &s) || !s.st_size) return NULL;
    void *p = mmap(NULL, (size_t)s.st_size, PROT_READ, MAP_PRIVATE, f, 0);
    close(f);
    return p == MAP_FAILED ? NULL : p;
}

/* ---- Discord: a socket in the folder of the user instead of a named pipe ---- */

int64_t CreateFileA(const char *name, uint32_t access, uint32_t share, void *safety, uint32_t how, uint32_t flags, int64_t like) {
    const char *pipe = strstr(name, "discord-ipc-");
    if (!pipe) return -1;
    const char *run = getenv("XDG_RUNTIME_DIR"), *subs[] = {"", "app/com.discordapp.Discord/", "snap.discord/", ".flatpak/com.discordapp.Discord/xdg-run/"};
    for (int i = 0; i < 4; i++) {
        struct sockaddr_un a = {.sun_family = AF_UNIX};
        if (snprintf(a.sun_path, sizeof a.sun_path, "%s/%s%s", run ? run : "/tmp", subs[i], pipe) >= (int)sizeof a.sun_path) continue;
        int s = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
        if (s < 0) return -1;
        if (!connect(s, (struct sockaddr *)&a, sizeof a)) return s + HAND;
        close(s);
    }
    return -1;
}
int32_t WriteFile(int64_t file, void *data, uint32_t n, uint32_t *done, void *later) {
    ssize_t k = send((int)file - HAND, data, n, MSG_NOSIGNAL);
    if (done) *done = k < 0 ? 0 : (uint32_t)k;
    return k == (ssize_t)n;
}
int32_t ReadFile(int64_t file, void *data, uint32_t n, uint32_t *done, void *later) {
    ssize_t k = recv((int)file - HAND, data, n, 0);
    if (done) *done = k < 0 ? 0 : (uint32_t)k;
    return k > 0;
}
int32_t PeekNamedPipe(int64_t pipe, void *data, uint32_t n, uint32_t *got, uint32_t *there, uint32_t *left) {
    int k = 0;
    char c;
    if (ioctl((int)pipe - HAND, FIONREAD, &k)) return 0;
    if (k == 0 && recv((int)pipe - HAND, &c, 1, MSG_PEEK | MSG_DONTWAIT) == 0) return 0; /* (Discord has left) */
    if (there) *there = (uint32_t)k;
    return 1;
}
int32_t CloseHandle(int64_t h) { return h >= HAND && !close((int)h - HAND); }

/* ---- network ---- */

static __thread int net_error;
static int told(int r) { if (r < 0) net_error = errno == EAGAIN || errno == EWOULDBLOCK ? 10035 : errno; return r; }
int32_t WSAStartup(uint16_t version, void *about) { return 0; }
int32_t WSAGetLastError(void) { return net_error; }
uint64_t tf_socket(int32_t family, int32_t kind, int32_t protocol) { int s = told(socket(family, kind | SOCK_CLOEXEC, protocol)); return s < 0 ? UINT64_MAX : (uint64_t)s; }
int32_t tf_connect(uint64_t s, void *to, int32_t size) { return told(connect((int)s, to, (socklen_t)size)); }
int32_t tf_send(uint64_t s, void *from, int32_t size, int32_t flags) { return told((int)send((int)s, from, (size_t)size, MSG_NOSIGNAL)); }
int32_t tf_recv(uint64_t s, void *to, int32_t size, int32_t flags) { return told((int)recv((int)s, to, (size_t)size, 0)); }
int32_t tf_setsockopt(uint64_t s, int32_t level, int32_t what, void *value, int32_t size) { return told(setsockopt((int)s, level, what, value, (socklen_t)size)); }
int32_t closesocket(uint64_t s) { return close((int)s); }
int32_t ioctlsocket(uint64_t s, int32_t what, uint32_t *value) { int on = value && *value; return ioctl((int)s, FIONBIO, &on); }

/* ---- sound ---- */

/* The pieces the game hands over, played one after the other; a piece that has been played gets the mark "done" (WAVEHDR: data at 0, size at 8, marks at 24). */
static SDL_AudioDeviceID card;
static uint8_t *queue[64];
static unsigned q_in, q_out, q_at;
static void SDLCALL feed(void *me, Uint8 *to, int n) {
    while (n > 0) {
        if (q_out == q_in) { memset(to, 0, (size_t)n); return; }
        uint8_t *h = queue[q_out % 64], *data = *(uint8_t **)h;
        unsigned size = *(uint32_t *)(h + 8), part = size - q_at < (unsigned)n ? size - q_at : (unsigned)n;
        memcpy(to, data + q_at, part);
        to += part;
        n -= (int)part;
        q_at += part;
        if (q_at >= size) { q_at = 0; q_out++; __atomic_or_fetch((uint32_t *)(h + 24), 1, __ATOMIC_RELEASE); }
    }
}
uint32_t waveOutOpen(void **handle, uint32_t device, void *form, void *back, void *mine, uint32_t flags) {
    if (!sdl() || p_SDL_InitSubSystem(SDL_INIT_AUDIO)) return 2;
    SDL_AudioSpec want = {.freq = (int)((uint32_t *)form)[1], .format = AUDIO_S16LSB, .channels = (Uint8)((uint16_t *)form)[1], .samples = 512, .callback = feed}, got;
    card = p_SDL_OpenAudioDevice(NULL, 0, &want, &got, 0);
    if (!card) return 2;
    *handle = &card;
    p_SDL_PauseAudioDevice(card, 0);
    return 0;
}
uint32_t waveOutPrepareHeader(void *handle, void *head, uint32_t size) { *(uint32_t *)((uint8_t *)head + 24) |= 2; return 0; }
uint32_t waveOutWrite(void *handle, void *head, uint32_t size) {
    p_SDL_LockAudioDevice(card);
    if (q_in - q_out < 64) queue[q_in++ % 64] = head;
    p_SDL_UnlockAudioDevice(card);
    return 0;
}
uint32_t waveOutReset(void *handle) {
    p_SDL_LockAudioDevice(card);
    while (q_out != q_in) *(uint32_t *)(queue[q_out++ % 64] + 24) |= 1;
    q_at = 0;
    p_SDL_UnlockAudioDevice(card);
    return 0;
}
uint32_t waveOutClose(void *handle) { p_SDL_CloseAudioDevice(card); return 0; }

/* ---- letters ---- */

/* Free fonts of the same width as the ones Windows has: Selawik for Segoe UI, Liberation for Arial and Courier New, Barlow for Bahnschrift;
   what they lack comes from DejaVu Sans. */
typedef struct { const char *face; int most; const char *file; float wide; } Kind;
static const Kind kinds[] = {
    {"Segoe UI Semibold", 1000, "selawksb.ttf", 1}, {"Bahnschrift SemiBold", 1000, "Barlow-SemiBold.ttf", 1}, {"Segoe UI Symbol", 1000, "DejaVuSans.ttf", 1}, {"Cambria Math", 1000, "DejaVuSans.ttf", 1},
    {"Cascadia Mono", 550, "LiberationMono-Regular.ttf", 0.976f}, {"Cascadia Mono", 1000, "LiberationMono-Bold.ttf", 0.976f},
    {"Segoe UI", 325, "selawkl.ttf", 1}, {"Segoe UI", 375, "selawksl.ttf", 1}, {"Segoe UI", 550, "selawk.ttf", 1}, {"Segoe UI", 650, "selawksb.ttf", 1}, {"Segoe UI", 1000, "selawkb.ttf", 1},
    {"Arial", 550, "LiberationSans-Regular.ttf", 1}, {"Arial", 1000, "LiberationSans-Bold.ttf", 1},
    {"Arial Narrow", 550, "LiberationSans-Regular.ttf", 0.82f}, {"Arial Narrow", 1000, "LiberationSans-Bold.ttf", 0.82f},
    {"Consolas", 550, "LiberationMono-Regular.ttf", 0.916f}, {"Consolas", 1000, "LiberationMono-Bold.ttf", 0.916f},
    {"Courier New", 550, "LiberationMono-Regular.ttf", 1}, {"Courier New", 1000, "LiberationMono-Bold.ttf", 1},
    {"Bahnschrift", 450, "Barlow-Regular.ttf", 1}, {"Bahnschrift", 550, "Barlow-Medium.ttf", 1}, {"Bahnschrift", 650, "Barlow-SemiBold.ttf", 1}, {"Bahnschrift", 1000, "Barlow-Bold.ttf", 1},
    {"Bahnschrift SemiCondensed", 550, "Barlow-Medium.ttf", 0.9f}, {"Bahnschrift SemiCondensed", 1000, "Barlow-SemiBold.ttf", 0.9f},
    {NULL, 550, "LiberationSans-Regular.ttf", 1}, {NULL, 1000, "LiberationSans-Bold.ttf", 1}};
typedef struct { uint16_t first, second; int32_t by; } Pair;
typedef struct { const char *file; stbtt_fontinfo info; bool good; Pair *pairs; int pair_n; } Book;
static Book books[32];
static int book_n;
static pthread_mutex_t book_m = PTHREAD_MUTEX_INITIALIZER;
static Book *book(const char *file) {
    pthread_mutex_lock(&book_m);
    Book *b = NULL;
    for (int i = 0; i < book_n; i++) if (!strcmp(books[i].file, file)) b = &books[i];
    if (!b && book_n < 32) {
        b = &books[book_n++];
        b->file = file;
        char p[3300];
        snprintf(p, sizeof p, "%s/native/data/fonts/%s", base(), file);
        FILE *f = fopen(p, "rb");
        if (f) {
            fseek(f, 0, SEEK_END);
            long n = ftell(f);
            rewind(f);
            unsigned char *d = malloc((size_t)n + 1);
            b->good = d && fread(d, 1, (size_t)n, f) == (size_t)n && stbtt_InitFont(&b->info, d, stbtt_GetFontOffsetForIndex(d, 0));
            fclose(f);
        }
        if (!b->good) fprintf(stderr, "no letters: %s\n", p);
    }
    pthread_mutex_unlock(&book_m);
    return b && b->good ? b : NULL;
}
typedef struct { Book *main, *more; int high; float wide; } Face;
typedef struct { Face *face; } Dc;
void *CreateCompatibleDC(void *dc) { return calloc(1, sizeof(Dc)); }
int32_t DeleteDC(void *dc) { free(dc); return 1; }
void *CreateFontA(int32_t high, int32_t wide, int32_t slope, int32_t turn, int32_t weight, uint32_t italic, uint32_t under, uint32_t through, uint32_t set, uint32_t out, uint32_t clip, uint32_t quality, uint32_t pitch, const char *name) {
    const Kind *k = NULL;
    for (size_t i = 0; i < sizeof kinds / sizeof *kinds && !k; i++)
        if ((!kinds[i].face || (name && !strcasecmp(kinds[i].face, name))) && weight <= kinds[i].most) k = &kinds[i];
    if (!k) k = &kinds[5];
    Face *f = calloc(1, sizeof *f);
    f->main = book(k->file);
    f->more = book(weight > 550 ? "DejaVuSans-Bold.ttf" : "DejaVuSans.ttf");
    f->high = high < 0 ? -high : high;
    f->wide = k->wide;
    return f;
}
void *SelectObject(void *dc, void *what) { Dc *d = dc; void *before = d->face; d->face = what; return before; }
int32_t DeleteObject(void *what) { free(what); return 1; }
int32_t GetDeviceCaps(void *dc, int32_t what) { return what == 88 || what == 90 ? 96 : 0; }
/* Height, points above and below the line. */
int32_t GetTextMetricsW(void *dc, void *about) {
    Face *f = ((Dc *)dc)->face;
    int up = 0, down = 0, gap = 0, *a = about;
    if (!f || !f->main) return 0;
    stbtt_GetFontVMetrics(&f->main->info, &up, &down, &gap);
    float s = stbtt_ScaleForMappingEmToPixels(&f->main->info, (float)f->high);
    a[1] = (int)lroundf((float)up * s);
    a[2] = (int)lroundf((float)-down * s);
    a[0] = a[1] + a[2];
    a[3] = 0;
    return 1;
}
/* How much closer two letters stand; worked out once for a font, for the letters and signs of ASCII. */
uint32_t GetKerningPairsW(void *dc, uint32_t many, void *pairs) {
    Face *f = ((Dc *)dc)->face;
    if (!f || !f->main) return 0;
    Book *b = f->main;
    pthread_mutex_lock(&book_m);
    if (!b->pairs) {
        int g[95];
        b->pairs = malloc(sizeof(Pair) * 95 * 95);
        for (int i = 0; i < 95; i++) g[i] = stbtt_FindGlyphIndex(&b->info, 32 + i);
        for (int i = 0; b->pairs && i < 95 * 95; i++) {
            int by = stbtt_GetGlyphKernAdvance(&b->info, g[i / 95], g[i % 95]);
            if (by) b->pairs[b->pair_n++] = (Pair){(uint16_t)(32 + i / 95), (uint16_t)(32 + i % 95), by};
        }
    }
    pthread_mutex_unlock(&book_m);
    if (!pairs || !b->pairs) return (uint32_t)b->pair_n;
    float s = stbtt_ScaleForMappingEmToPixels(&b->info, (float)f->high) * f->wide;
    Pair *to = pairs;
    uint32_t n = many < (uint32_t)b->pair_n ? many : (uint32_t)b->pair_n;
    for (uint32_t i = 0; i < n; i++) { to[i] = b->pairs[i]; to[i].by = (int32_t)lroundf((float)to[i].by * s); }
    return n;
}
/* GGO_NATIVE: every outline is a head (its bytes, 24, the first point), then pieces: 1 = straight lines, 2 = bows; numbers with 16 bits behind the point. */
static uint32_t outline(stbtt_fontinfo *i, int g, float sx, float sy, uint32_t size, uint8_t *to) {
    stbtt_vertex *v;
    int n = stbtt_GetGlyphShape(i, g, &v);
    uint32_t at = 0, head = 0;
#define PUT32(x) do { if (to && at + 4 <= size) *(int32_t *)(to + at) = (int32_t)(x); at += 4; } while (0)
#define PUT16(x) do { if (to && at + 2 <= size) *(uint16_t *)(to + at) = (uint16_t)(x); at += 2; } while (0)
#define SPOT(x, y) do { PUT32(lroundf((float)(x) * sx * 65536)); PUT32(lroundf((float)(y) * sy * 65536)); } while (0)
    for (int k = 0; k <= n; k++) {
        if (k == n || v[k].type == STBTT_vmove) {
            if (at > head && to && head + 4 <= size) *(uint32_t *)(to + head) = at - head;
            if (k == n) break;
            head = at;
            PUT32(0);
            PUT32(24);
            SPOT(v[k].x, v[k].y);
        } else if (v[k].type == STBTT_vline) { PUT16(1); PUT16(1); SPOT(v[k].x, v[k].y); }
        else { PUT16(2); PUT16(2); SPOT(v[k].cx, v[k].cy); SPOT(v[k].x, v[k].y); }
    }
    stbtt_FreeShape(i, v);
    return at;
}
/* kind 2 = the outline; else GGO_GRAY8_BITMAP: about = width, height, left, up (int), step (short); 65 steps of grey, rows of whole fours. */
uint32_t GetGlyphOutlineW(void *dc, uint32_t letter, uint32_t kind, void *about, uint32_t size, void *data, void *matrix) {
    Face *f = ((Dc *)dc)->face;
    if (!f || !f->main) return UINT32_MAX;
    stbtt_fontinfo *i = &f->main->info;
    float wide = f->wide;
    int g = stbtt_FindGlyphIndex(i, (int)letter);
    if (!g && f->more && letter != 32) { i = &f->more->info; g = stbtt_FindGlyphIndex(i, (int)letter); wide = 1; }
    if (!g && letter != 32) return UINT32_MAX;
    float s = stbtt_ScaleForMappingEmToPixels(i, (float)f->high);
    int x0, y0, x1, y1, step, left, *a = about;
    stbtt_GetGlyphBitmapBox(i, g, s * wide, s, &x0, &y0, &x1, &y1);
    stbtt_GetGlyphHMetrics(i, g, &step, &left);
    int w = x1 - x0, h = y1 - y0;
    a[0] = w;
    a[1] = h;
    a[2] = x0;
    a[3] = -y0;
    ((int16_t *)about)[8] = (int16_t)lroundf((float)step * s * wide);
    ((int16_t *)about)[9] = 0;
    if (kind == 2) return outline(i, g, s * wide, s, data ? size : 0, data);
    if (w <= 0 || h <= 0) return 0;
    int line = (w + 3) / 4 * 4;
    uint32_t need = (uint32_t)(line * h);
    if (!data || !size) return need;
    if (size < need) return UINT32_MAX;
    unsigned char *to = data;
    memset(to, 0, need);
    stbtt_MakeGlyphBitmap(i, to, w, h, line, s * wide, s, g);
    for (uint32_t k = 0; k < need; k++) to[k] = (unsigned char)((to[k] * 64 + 127) / 255);
    return need;
}

/* ---- pictures ---- */

typedef struct { int w, h; unsigned char *p; } Bitmap;
int32_t GdiplusStartup(uint64_t *token, void *start, void *out) { *token = 1; return 0; }
int32_t GdipCreateBitmapFromFile(uint16_t *name, void **bitmap) {
    char p[4096];
    int n;
    narrow(name, p, sizeof p);
    FILE *f = tf_fopen(p, "rb");
    if (!f) return 10;
    Bitmap *b = calloc(1, sizeof *b);
    b->p = stbi_load_from_file(f, &b->w, &b->h, &n, 4);
    fclose(f);
    if (!b->p) { free(b); return 2; }
    *bitmap = b;
    return 0;
}
int32_t GdipGetImageWidth(void *b, uint32_t *w) { *w = (uint32_t)((Bitmap *)b)->w; return 0; }
int32_t GdipGetImageHeight(void *b, uint32_t *h) { *h = (uint32_t)((Bitmap *)b)->h; return 0; }
/* about: width, height, bytes of a row, format (int), the place of the points at byte 16; wanted: blue, green, red, alpha. */
int32_t GdipBitmapLockBits(void *bitmap, int32_t *part, uint32_t how, int32_t format, void *about) {
    Bitmap *b = bitmap;
    int row = ((int *)about)[2];
    unsigned char *to = ((unsigned char **)about)[2];
    for (int y = 0; y < b->h; y++) {
        const unsigned char *s = b->p + (size_t)y * b->w * 4;
        unsigned char *d = to + (ptrdiff_t)y * row;
        for (int x = 0; x < b->w; x++, s += 4, d += 4) { d[0] = s[2]; d[1] = s[1]; d[2] = s[0]; d[3] = s[3]; }
    }
    return 0;
}
int32_t GdipBitmapUnlockBits(void *bitmap, void *about) { return 0; }
int32_t GdipDisposeImage(void *bitmap) { stbi_image_free(((Bitmap *)bitmap)->p); free(bitmap); return 0; }
