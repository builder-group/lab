#!/bin/sh
# Seeds the targets' corpora from the crate's corpus, its specs, whose examples they hold, and the playground
# workspace, and writes the dictionary from the pieces of syntax `tests/fuzz.rs` builds pages from
set -e
cd "$(dirname "$0")"
playground=../../../tests/playground/workspace
for target in parse roundtrip serialize_edit; do
    mkdir -p "corpus/$target"
    cp ../tests/corpus/*.md ../SPEC.md ../COMPATIBILITY.md ../README.md "corpus/$target/"
    find "$playground" -name '*.md' | while read -r page; do
        cp "$page" "corpus/$target/playground-$(echo "$page" | cksum | cut -d ' ' -f 1).md"
    done
done
# Each `"…",` line of `PIECES`, its Rust escapes turned into the dictionary's `\xNN`
perl -ne '
    if (/const PIECES/) { $on = 1; next }
    exit if $on && /^\s*\];/;
    next unless $on && /^\s*"(.*)",\s*$/;
    my $s = $1;
    $s =~ s/\\(u\{([0-9a-f]+)\}|[rnt\\"])/$2 ne "" ? chr(hex($2)) : {r => "\r", n => "\n", t => "\t", "\\" => "\\", "\"" => "\""}->{$1}/ge;
    utf8::encode($s);
    $s =~ s/([^\x20-\x7e]|["\\])/sprintf("\\x%02X", ord($1))/ge;
    print "\"$s\"\n";
' ../tests/fuzz.rs > markdown.dict
