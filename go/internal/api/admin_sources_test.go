package api

import (
	"os"
	"path/filepath"
	"testing"
)

func TestCollectAdminSources(t *testing.T) {
	root := t.TempDir()
	write := func(rel, body string) {
		fp := filepath.Join(root, rel)
		if err := os.MkdirAll(filepath.Dir(fp), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(fp, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("sources/slocal001.json", `{"id":"slocal001","title":"本机讲义","kind":"pdf","chars":120,"extractor":"pdf","origin":"a.pdf","text":"本机资料正文","createdAt":100}`)
	write("u/u1/sources/s11111111.json", `{"id":"s11111111","title":"网页文章","kind":"url","chars":300,"extractor":"readability-v2","origin":"https://e.com/a","text":"网页资料正文","createdAt":300}`)
	write("u/u1/sources/s22222222.json", `{"id":"s22222222","title":"课件","kind":"pptx","chars":80,"extractor":"pptx","origin":"b.pptx","text":"课件正文","createdAt":200}`)
	write("u/u2/sources/s33333333.json", `{"id":"s33333333","title":"笔记","kind":"text","chars":50,"extractor":"tidy","origin":"c.txt","text":"笔记正文","createdAt":150}`)
	owners := map[string]string{"": "本机", "u1": "alice@example.com", "u2": "游客 u2"}

	d := collectAdminSources(root, owners, "")
	if len(d.rows) != 4 || d.byKind["pdf"] != 1 || d.byKind["url"] != 1 || d.byKind["pptx"] != 1 || d.byKind["text"] != 1 || d.totalChars != 550 {
		t.Fatalf("unexpected data: rows=%d byKind=%v chars=%d", len(d.rows), d.byKind, d.totalChars)
	}
	if d.userAgg["u1"] == nil || d.userAgg["u1"].Count != 2 || d.userAgg["u1"].Chars != 380 || d.userAgg["u1"].Owner != "alice@example.com" {
		t.Fatalf("unexpected user agg: %+v", d.userAgg["u1"])
	}
	localAgg := d.userAgg[""]
	if localAgg == nil || localAgg.Owner != "本机" || d.userAgg["u2"].Owner != "游客 u2" {
		t.Fatalf("owner labels wrong: %+v %+v", d.userAgg[""], d.userAgg["u2"])
	}

	dq := collectAdminSources(root, owners, "pdf")
	if len(dq.rows) != 1 || dq.rows[0].ID != "slocal001" {
		t.Fatalf("q filter failed: %+v", dq.rows)
	}
	dq2 := collectAdminSources(root, owners, "alice")
	if len(dq2.rows) != 2 {
		t.Fatalf("owner filter failed: %+v", dq2.rows)
	}
}
