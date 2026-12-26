#!/usr/bin/perl
# T-Flight on macOS: hands the game folder to the browser on this computer (127.0.0.1 only). Browsers do not load a game from
# plain files, and perl is part of macOS, so nothing has to be installed. Same rules as tools/app/Launcher/Program.cs.
#   perl server.pl <game folder> <port> <file touched while a game window is open>     prints the port it got
use strict; use warnings;
use IO::Socket::INET; use IO::Select; use Socket qw(IPPROTO_TCP TCP_NODELAY);
my ($root, $port, $alive) = @ARGV;
my %mime = (html => 'text/html; charset=utf-8', js => 'text/javascript; charset=utf-8', mjs => 'text/javascript; charset=utf-8', json => 'application/json', css => 'text/css',
  png => 'image/png', jpg => 'image/jpeg', jpeg => 'image/jpeg', webp => 'image/webp', svg => 'image/svg+xml', glb => 'model/gltf-binary', gltf => 'model/gltf+json', wasm => 'application/wasm',
  ktx2 => 'image/ktx2', mp3 => 'audio/mpeg', ogg => 'audio/ogg', wav => 'audio/wav', txt => 'text/plain; charset=utf-8');
# the browser keeps the settings per address, so the port stays the same from start to start; any free one if it is taken
my $srv = IO::Socket::INET->new(LocalAddr => '127.0.0.1', LocalPort => $port, Listen => 128, ReuseAddr => 1, Proto => 'tcp')
  || IO::Socket::INET->new(LocalAddr => '127.0.0.1', LocalPort => 0, Listen => 128, Proto => 'tcp') or die "no port: $!\n";
$SIG{PIPE} = 'IGNORE'; $SIG{CHLD} = 'IGNORE'; $| = 1; print $srv->sockport, "\n"; close STDOUT;
while (1) {
  my $c = $srv->accept or next; my $pid = fork;
  if ($pid) { close $c; next; }
  close $srv if defined $pid; $c->setsockopt(IPPROTO_TCP, TCP_NODELAY, 1); binmode $c;
  serve($c); close $c; exit 0 if defined $pid;
}

sub out { my ($c, $b) = @_; my $o = 0; while ($o < length $b) { my $n = syswrite($c, $b, length($b) - $o, $o); return 0 unless $n; $o += $n; } return 1; }

sub serve {
  my $c = shift; my $sel = IO::Select->new($c); my $buf = '';
  while (1) { # several requests over one connection
    until ($buf =~ /\r\n\r\n/) { return if length $buf > 16384 || !$sel->can_read(30); my $n = sysread($c, $buf, 8192, length $buf); return unless $n; }
    my ($head, $rest) = $buf =~ /^(.*?)\r\n\r\n(.*)$/s; my ($m, $u) = $head =~ m{^(\S+) (\S+)}; my ($len) = $head =~ /^content-length:\s*(\d+)/mi; $len ||= 0; return if !defined $u || $len > 65536;
    while (length $rest < $len) { return unless $sel->can_read(10); my $n = sysread($c, $rest, 8192, length $rest); return unless $n; }
    $buf = substr $rest, $len; my $last = $head =~ /^connection:\s*close/mi; my $k = $last ? 'close' : 'keep-alive';
    $u =~ s/[?#].*//s; $u =~ s/%([0-9A-Fa-f]{2})/chr hex $1/ge;
    if ($u eq '/mac-alive') { # held open by the game page: as long as it stands, a window is open
      return unless out($c, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n");
      while (out($c, ": 1\n\n")) { if (open my $f, '>', $alive) { print $f $$; close $f; } if ($sel->can_read(4)) { my $x; return unless sysread $c, $x, 512; } } return;
    }
    if ($u eq '/presence') { return unless out($c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 12\r\nConnection: $k\r\n\r\n{\"on\":false}"); return if $last; next; } # Discord status: Windows only
    $u .= 'index.html' if $u =~ m{/$}; my $file = "$root$u"; my $f;
    if ($u !~ m{^/} || $u =~ m{(^|/)\.\.?(/|$)|\\|\0} || !-f $file || !open $f, '<:raw', $file) { return unless out($c, "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nConnection: $k\r\n\r\nNot found"); return if $last; next; }
    my ($ext) = $file =~ /\.([^.\/]+)$/; my $size = -s $f; my $type = $mime{lc($ext // '')} || 'application/octet-stream';
    return unless out($c, "HTTP/1.1 200 OK\r\nContent-Type: $type\r\nContent-Length: $size\r\nCache-Control: no-cache\r\nConnection: $k\r\n\r\n");
    if ($m ne 'HEAD') { my $b; while ($size > 0) { my $n = sysread $f, $b, $size < 262144 ? $size : 262144; return unless $n; return unless out($c, $b); $size -= $n; } }
    close $f; return if $last;
  }
}
