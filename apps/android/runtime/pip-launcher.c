/* Termove, GPL-3.0-only. APK-owned launcher; never execute a script from app data. */
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#ifndef TERMOVE_MODULE
#define TERMOVE_MODULE "pip"
#endif

int main(int argc, char **argv) {
    char executable[PATH_MAX];
    ssize_t size = readlink("/proc/self/exe", executable, sizeof(executable) - 1);
    if (size < 0) { perror("pip: readlink"); return 1; }
    executable[size] = '\0';
    char *name = strrchr(executable, '/');
    if (!name || (size_t)(name - executable) + sizeof("/libtermove_python3.so") > sizeof(executable)) return 1;
    strcpy(name, "/libtermove_python3.so");
    char **args = calloc((size_t)argc + 3, sizeof(char *));
    if (!args) return 1;
    args[0] = executable; args[1] = "-m"; args[2] = TERMOVE_MODULE;
    for (int i = 1; i < argc; i++) args[i + 2] = argv[i];
    execv(executable, args);
    perror("pip: python");
    free(args);
    return 1;
}
