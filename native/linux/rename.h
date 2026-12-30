/* rename.h: in front of externs.c, which Rain Plus Plus writes: these names mean something else on Linux; tflinux.c has them under another name. */
#define fopen tf_fopen
#define socket tf_socket
#define connect tf_connect
#define send tf_send
#define recv tf_recv
#define setsockopt tf_setsockopt
