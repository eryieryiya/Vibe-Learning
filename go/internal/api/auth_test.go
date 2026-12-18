package api

import (
	"encoding/hex"
	"strings"
	"testing"
)

func TestPBKDF2SHA256KnownVector(t *testing.T) {
	// RFC 7914 / 常见 PBKDF2-HMAC-SHA256 测试向量：password/salt/1/32
	got := hex.EncodeToString(pbkdf2SHA256([]byte("password"), []byte("salt"), 1, 32))
	want := "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"
	if got != want {
		t.Fatalf("pbkdf2 vector = %s, want %s", got, want)
	}
	got2 := hex.EncodeToString(pbkdf2SHA256([]byte("password"), []byte("salt"), 2, 32))
	want2 := "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"
	if got2 != want2 {
		t.Fatalf("pbkdf2 vector iter2 = %s, want %s", got2, want2)
	}
}

func TestPasswordHashAndVerify(t *testing.T) {
	salt := "00112233445566778899aabb"
	h := hashPassword("AdminPass#2026", salt)
	if !strings.HasPrefix(h, "pbkdf2$120000$") {
		t.Fatalf("unexpected hash format: %.30s", h)
	}
	if !verifyPassword("AdminPass#2026", salt, h) {
		t.Fatal("correct password rejected")
	}
	if verifyPassword("wrong", salt, h) {
		t.Fatal("wrong password accepted")
	}
	// 旧格式（legacyHash）仍可校验
	legacy := legacyHash("oldpass", salt)
	if !verifyPassword("oldpass", salt, legacy) || verifyPassword("nope", salt, legacy) {
		t.Fatal("legacy hash verify broken")
	}
}
