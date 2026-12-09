/* Termove package execution adapter, GPL-3.0-only.
 * Interpose libc process creation to run downloaded ELF through Android's loader.
 * This is compatibility plumbing, not a permission or sandbox boundary.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/syscall.h>
#include <unistd.h>

extern char **environ;
static const char loader[] = "/system/bin/linker64";
static const char marker[] = "TERMOVE_EXECUTABLE=";

typedef struct {
    const char *file;
    char path[PATH_MAX], interpreter[PATH_MAX], option[256], self[PATH_MAX + 32];
    char **argv, **env;
} Invocation;

static void release(Invocation *call) { free(call->argv); free(call->env); }
static int count(char *const list[]) { int n = 0; if (list) while (list[n]) n++; return n; }
static int locate(const char *name, char *result, size_t size) {
    if (strchr(name, '/')) {
        if (strlen(name) >= size) { errno = ENAMETOOLONG; return -1; }
        strcpy(result, name); return 0;
    }
    const char *path = getenv("PATH");
    if (!path) path = "/system/bin";
    while (1) {
        const char *end = strchr(path, ':');
        size_t n = end ? (size_t)(end - path) : strlen(path);
        int length = n ? snprintf(result, size, "%.*s/%s", (int)n, path, name) : snprintf(result, size, "%s", name);
        if (length > 0 && (size_t)length < size && access(result, X_OK) == 0) return 0;
        if (!end) break;
        path = end + 1;
    }
    errno = ENOENT; return -1;
}

static int prepare(Invocation *call, const char *file, char *const argv[], char *const env[], int search) {
    memset(call, 0, sizeof(*call));
    if (search) { if (locate(file, call->path, sizeof(call->path))) return -1; }
    else {
        if (strlen(file) >= sizeof(call->path)) { errno = ENAMETOOLONG; return -1; }
        strcpy(call->path, file);
    }
    const char *prefix = getenv("TERMOVE_PACKAGE_PREFIX");
    const char *native = getenv("TERMOVE_NATIVE");
    const char old[] = "/data/data/com.termux/files/usr";
    if (native && (!strcmp(call->path, "/bin/sh") || !strcmp(call->path, "/usr/bin/sh") ||
                   !strcmp(call->path, "/data/data/com.termux/files/usr/bin/sh"))) {
        snprintf(call->path, sizeof(call->path), "%s/libtermove_bash.so", native);
    } else if (prefix && !strncmp(call->path, old, sizeof(old) - 1) && call->path[sizeof(old) - 1] == '/') {
        char suffix[PATH_MAX]; strcpy(suffix, call->path + sizeof(old) - 1);
        if (strlen(prefix) + strlen(suffix) >= sizeof(call->path)) { errno = ENAMETOOLONG; return -1; }
        strcpy(call->path, prefix); strcat(call->path, suffix);
    }
    call->file = call->path;
    char head[1024];
    int fd = open(call->file, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return 0; /* Let libc preserve the original error. */
    ssize_t bytes = read(fd, head, sizeof(head) - 1); close(fd);
    if (bytes < 2) return 0;
    head[bytes] = '\0';
    int argc = count(argv), envc = count(env), script = head[0] == '#' && head[1] == '!';
    int elf = bytes >= 4 && !memcmp(head, "\177ELF", 4);
    char resolved[PATH_MAX];
    if (elf && realpath(call->path, resolved) && (strncmp(resolved, "/system/", 8) == 0 || strncmp(resolved, "/apex/", 6) == 0 ||
        (native && strncmp(resolved, native, strlen(native)) == 0))) return 0;
    if (!elf && !script) return 0;
    call->argv = calloc((size_t)argc + 5, sizeof(char *));
    call->env = calloc((size_t)envc + 2, sizeof(char *));
    if (!call->argv || !call->env) { release(call); errno = ENOMEM; return -1; }
    int out = 0;
    if (script) {
        char *start = head + 2;
        while (*start == ' ' || *start == '\t') start++;
        char *end = start + strcspn(start, " \t\r\n");
        char delimiter = *end; *end = '\0';
        const char *base = strrchr(start, '/'); base = base ? base + 1 : start;
        if (!strcmp(base, "sh")) base = "bash";
        if (locate(base, call->interpreter, sizeof(call->interpreter))) { release(call); return -1; }
        if (delimiter == ' ' || delimiter == '\t') {
            start = end + 1; while (*start == ' ' || *start == '\t') start++;
            end = start + strcspn(start, "\r\n"); *end = '\0';
            if (strlen(start) >= sizeof(call->option)) { release(call); errno = E2BIG; return -1; }
            strcpy(call->option, start);
        }
        call->file = call->interpreter;
        call->argv[out++] = call->interpreter;
        if (*call->option) call->argv[out++] = call->option;
        call->argv[out++] = call->path;
        for (int i = 1; i < argc; i++) call->argv[out++] = argv[i];
        /* Interpreter can itself be a downloaded ELF (e.g. node). */
        if (realpath(call->interpreter, resolved) && native && !strncmp(resolved, native, strlen(native))) return 0;
        if (!strncmp(call->interpreter, "/system/", 8)) return 0;
        for (int i = out; i > 0; i--) call->argv[i] = call->argv[i - 1];
        call->argv[0] = (char *)loader;
        snprintf(call->self, sizeof(call->self), "%s%s", marker, call->interpreter);
    } else {
        call->argv[out++] = (char *)loader;
        call->argv[out++] = call->path;
        for (int i = 1; i < argc; i++) call->argv[out++] = argv[i];
        snprintf(call->self, sizeof(call->self), "%s%s", marker, realpath(call->path, resolved) ? resolved : call->path);
    }
    out = 0;
    for (int i = 0; i < envc; i++) if (strncmp(env[i], marker, sizeof(marker) - 1)) call->env[out++] = env[i];
    call->env[out] = call->self;
    call->file = loader;
    return 0;
}

int execve(const char *file, char *const argv[], char *const env[]) {
    Invocation call;
    if (prepare(&call, file, argv, env, 0)) return -1;
    int result = syscall(__NR_execve, call.file, call.argv ? call.argv : argv,
                         call.file == loader ? call.env : env);
    int error = errno; release(&call); errno = error; return result;
}
int execv(const char *file, char *const argv[]) { return execve(file, argv, environ); }
int execvpe(const char *file, char *const argv[], char *const env[]) {
    char path[PATH_MAX]; if (locate(file, path, sizeof(path))) return -1;
    return execve(path, argv, env);
}
int execvp(const char *file, char *const argv[]) { return execvpe(file, argv, environ); }

int posix_spawn(pid_t *pid, const char *file, const posix_spawn_file_actions_t *actions,
                const posix_spawnattr_t *attr, char *const argv[], char *const env[]) {
    Invocation call;
    if (prepare(&call, file, argv, env, 0)) return errno;
    int (*original)(pid_t *, const char *, const posix_spawn_file_actions_t *, const posix_spawnattr_t *, char *const[], char *const[]) = dlsym(RTLD_NEXT, "posix_spawn");
    if (!original) { release(&call); return ENOSYS; }
    int result = original(pid, call.file, actions, attr, call.argv ? call.argv : argv, call.file == loader ? call.env : env);
    release(&call); return result;
}
int posix_spawnp(pid_t *pid, const char *file, const posix_spawn_file_actions_t *actions,
                 const posix_spawnattr_t *attr, char *const argv[], char *const env[]) {
    char path[PATH_MAX]; if (locate(file, path, sizeof(path))) return errno;
    return posix_spawn(pid, path, actions, attr, argv, env);
}

ssize_t readlink(const char *path, char *buffer, size_t size) {
    /* Node uses /proc/self/exe for process.execPath; keep child_process/npm usable. */
    ssize_t result = syscall(__NR_readlinkat, AT_FDCWD, path, buffer, size);
    const char *self = getenv("TERMOVE_EXECUTABLE");
    if (self && !strcmp(path, "/proc/self/exe") && result >= (ssize_t)(sizeof("/bin/linker64") - 1) && !memcmp(buffer + result - (sizeof("/bin/linker64") - 1), "/bin/linker64", sizeof("/bin/linker64") - 1)) {
        size_t length = strlen(self); if (length > size) length = size;
        memcpy(buffer, self, length); return (ssize_t)length;
    }
    return result;
}
