// stands in front of gcc while testing: the same call with another level of optimising (RPP_O, default -O1), which compiles several times faster
#include <process.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(int n, char** a) {
    char* real = getenv("RPP_GCC"); char* level = getenv("RPP_O"); char** b = calloc(n + 12, sizeof(char*)); int k = 0;
    if (!real) { fprintf(stderr, "RPP_GCC is not set\n"); return 1; }
    b[k++] = real;
    for (int i = 1; i < n; i++) {
        if (getenv("RPP_SYM") && (!strcmp(a[i], "-s") || !strcmp(a[i], "-Wl,-s"))) continue; // names stay in the program (to find crashes)
        char* s = strcmp(a[i], "-O3") ? a[i] : level ? level : "-O1";
        if (strchr(s, ' ')) { char* q = malloc(strlen(s) + 3); sprintf(q, "\"%s\"", s); s = q; }
        b[k++] = s;
    }
    char* more = getenv("RPP_X"); // further words, for example -flto=8
    if (more && *more) for (char* w = strtok(_strdup(more), " "); w; w = strtok(0, " ")) b[k++] = w;
    char* mend = getenv("RPP_MEND"); // a Python script which repairs mistakes in the C file first
    if (mend && *mend) for (int i = 1; i < n; i++) if (strstr(a[i], "main.c")) _spawnlp(_P_WAIT, "python", "python", "-I", mend, a[i], (char*) 0);
    char* split = getenv("RPP_SPLIT"); // a Python script which cuts the big C file into parts that are compiled at the same time
    if (split && *split) for (int i = 1; i < n; i++) if (strstr(a[i], "main.c")) {
        char** c = calloc(k + 8, sizeof(char*)); int m = 0;
        c[m++] = "python"; c[m++] = "-I"; c[m++] = split;
        for (int j = 0; j < k; j++) c[m++] = b[j];
        return _spawnvp(_P_WAIT, "python", (const char* const*) c);
    }
    return _spawnv(_P_WAIT, real, (const char* const*) b);
}
