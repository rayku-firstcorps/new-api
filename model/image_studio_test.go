package model

import (
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// openImageStudioTestDB binds the package DB to SQLite (default), or to MySQL /
// PostgreSQL when TEST_MAINLAND_DB selects them with TEST_MYSQL_DSN /
// TEST_POSTGRES_DSN, so the same tests prove the lock and the queries on all
// three engines. The image studio tables are emptied first.
func openImageStudioTestDB(t *testing.T) {
	t.Helper()
	dialect := common.DatabaseTypeSQLite
	var driver gorm.Dialector = sqlite.Open("file:" + t.TempDir() + "/image-studio.db?_pragma=busy_timeout(10000)")
	switch os.Getenv("TEST_MAINLAND_DB") {
	case "mysql":
		dialect, driver = common.DatabaseTypeMySQL, mysql.Open(os.Getenv("TEST_MYSQL_DSN"))
	case "postgres":
		dialect, driver = common.DatabaseTypePostgreSQL, postgres.Open(os.Getenv("TEST_POSTGRES_DSN"))
	}
	db, err := gorm.Open(driver, &gorm.Config{})
	require.NoError(t, err)
	sqlDB, err := db.DB()
	require.NoError(t, err)
	previousDB, previousMain, previousLog := DB, common.MainDatabaseType(), common.LogDatabaseType()
	DB = db
	common.SetDatabaseTypes(dialect, previousLog)
	t.Cleanup(func() {
		DB = previousDB
		common.SetDatabaseTypes(previousMain, previousLog)
		require.NoError(t, sqlDB.Close())
	})
	tables := []any{&UserImage{}, &ImageLink{}, &ImageCanvas{}, &ImageCanvasItem{}, &ImageCanvasState{}, &ImageGenerationTemplate{}, &ImageJob{}}
	require.NoError(t, db.AutoMigrate(tables...))
	for _, table := range tables {
		require.NoError(t, db.Session(&gorm.Session{AllowGlobalUpdate: true}).Delete(table).Error)
	}
}

func newTestImage(t *testing.T, userID int, kind string, createdAt int64) *UserImage {
	t.Helper()
	id, err := NewImagePublicID("img_")
	require.NoError(t, err)
	img := &UserImage{
		PublicId: id, UserId: userID, Kind: kind, Prompt: "a lighthouse at dusk", Model: "test-image",
		Size: "1024x1024", Quality: "high", Width: 1024, Height: 1024, Format: "png", Bytes: 10,
		Sha256: strings.Repeat("a", 64), StorageDriver: "local", StorageKey: "1/2026/12/x.png", CreatedAt: createdAt,
	}
	stored, _, err := CreateUserImage(img, 0)
	require.NoError(t, err)
	return stored
}

func TestImagePublicIDsAndRefs(t *testing.T) {
	id, err := NewImagePublicID("img_")
	require.NoError(t, err)
	assert.True(t, IsImagePublicID(id), id)
	other, err := NewImagePublicID("img_")
	require.NoError(t, err)
	assert.NotEqual(t, id, other)

	for _, ref := range []string{id, "tpl_1", "tpl_4294967295"} {
		assert.True(t, IsImageRef(ref), ref)
	}
	for _, ref := range []string{"", "img_ABCDEFGHIJKLMNOPQRST", "img_abc", "img_" + strings.Repeat("a", 21), "tpl_0", "tpl_01", "tpl_12345678901", "tpl_1; DROP", "../" + id, id + "\n"} {
		assert.False(t, IsImageRef(ref), ref)
	}
}

func TestImageLibraryListingAndDelete(t *testing.T) {
	openImageStudioTestDB(t)
	const alice, bob = 101, 102

	// Five images in the same second plus older ones: paging must be stable.
	var ids []string
	for range 5 {
		ids = append(ids, newTestImage(t, alice, ImageKindGenerate, 2000).PublicId)
	}
	older := newTestImage(t, alice, ImageKindEdit, 1000)
	fav := newTestImage(t, alice, ImageKindUpload, 500)
	bobsImage := newTestImage(t, bob, ImageKindGenerate, 2000)
	_, err := SetUserImageFavorite(alice, fav.PublicId, true)
	require.NoError(t, err)

	seen := map[string]bool{}
	var order []string
	cursor := ""
	for {
		rows, next, err := ListUserImages(alice, ImageListFilter{Limit: 2, Cursor: cursor})
		require.NoError(t, err)
		for _, row := range rows {
			require.False(t, seen[row.PublicId], "duplicate across pages")
			seen[row.PublicId] = true
			order = append(order, row.PublicId)
		}
		if next == "" {
			break
		}
		cursor = next
	}
	assert.Len(t, order, 7, "every image of the user exactly once")
	assert.NotContains(t, order, bobsImage.PublicId)
	assert.Equal(t, []string{older.PublicId, fav.PublicId}, order[5:], "newest first")

	rows, _, err := ListUserImages(alice, ImageListFilter{Oldest: true, Limit: 3})
	require.NoError(t, err)
	assert.Equal(t, fav.PublicId, rows[0].PublicId)

	_, _, err = ListUserImages(alice, ImageListFilter{Cursor: encodeKeysetCursor("o", 1, 1)})
	assert.ErrorIs(t, err, ErrImageInvalidInput, "a cursor of the other sort direction is refused")
	_, _, err = ListUserImages(alice, ImageListFilter{Cursor: "not a cursor!"})
	assert.ErrorIs(t, err, ErrImageInvalidInput)

	rows, _, err = ListUserImages(alice, ImageListFilter{Favorite: true})
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, fav.PublicId, rows[0].PublicId)
	rows, _, err = ListUserImages(alice, ImageListFilter{Kind: ImageKindEdit})
	require.NoError(t, err)
	assert.Len(t, rows, 1)
	rows, _, err = ListUserImages(alice, ImageListFilter{From: 1500, To: 2500, Limit: 60})
	require.NoError(t, err)
	assert.Len(t, rows, 5)

	// LIKE metacharacters in the search text are literal.
	special := &UserImage{PublicId: "img_" + strings.Repeat("z", 20), UserId: alice, Kind: ImageKindGenerate, Prompt: "100%_done", Model: "m", Format: "png", CreatedAt: 3000, Sha256: strings.Repeat("b", 64)}
	_, _, err = CreateUserImage(special, 0)
	require.NoError(t, err)
	rows, _, err = ListUserImages(alice, ImageListFilter{Q: "%_"})
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, special.PublicId, rows[0].PublicId)
	rows, _, err = ListUserImages(alice, ImageListFilter{Q: "lighthouse"})
	require.NoError(t, err)
	assert.Len(t, rows, 7)

	// Cross-user access looks like a missing image.
	_, err = GetUserImage(bob, ids[0])
	assert.ErrorIs(t, err, ErrImageNotFound)
	_, err = SetUserImageFavorite(bob, ids[0], true)
	assert.ErrorIs(t, err, ErrImageNotFound)
	got, err := GetUserImage(alice, ids[0])
	require.NoError(t, err)
	assert.False(t, got.Favorite, "bob's favourite call did not touch alice's image")
	_, err = GetUserImage(alice, "img_../../etc/passwd")
	assert.ErrorIs(t, err, ErrImageNotFound)

	byRefs, err := GetUserImagesByRefs(alice, []string{older.PublicId, bobsImage.PublicId, ids[1]})
	require.NoError(t, err)
	require.Len(t, byRefs, 2)
	assert.Equal(t, []string{older.PublicId, ids[1]}, []string{byRefs[0].PublicId, byRefs[1].PublicId}, "requested order, foreign id left out")

	// Deleting removes the rows, the links and the canvas members of the user only.
	_, err = AddImageLink(alice, ids[0], ids[1])
	require.NoError(t, err)
	_, err = AddImageLink(alice, ids[1], ids[2])
	require.NoError(t, err)
	active, err := GetActiveImageCanvas(alice)
	require.NoError(t, err)
	_, err = AddImageCanvasItems(alice, active.Id, []string{ids[0], ids[1], ids[2]})
	require.NoError(t, err)

	removed, err := DeleteUserImages(alice, []string{ids[1], bobsImage.PublicId})
	require.NoError(t, err)
	require.Len(t, removed, 1, "bob's image is not alice's to delete")
	assert.Equal(t, ids[1], removed[0].PublicId)
	_, err = GetUserImage(bob, bobsImage.PublicId)
	assert.NoError(t, err)

	links, err := GetImageLinks(alice, []string{ids[0], ids[1], ids[2]})
	require.NoError(t, err)
	assert.Empty(t, links, "links ending or starting at the deleted image are gone")
	canvas, err := GetImageCanvas(alice, active.Id)
	require.NoError(t, err)
	var members []string
	for _, item := range canvas.Items {
		members = append(members, item.ImageRef)
	}
	assert.Equal(t, []string{ids[0], ids[2]}, members, "the deleted image left every canvas")
	assert.Greater(t, canvas.UpdatedAt, int64(0))

	_, err = DeleteUserImages(alice, nil)
	assert.ErrorIs(t, err, ErrImageInvalidInput)
}

func TestImageUploadDedupeAndLimit(t *testing.T) {
	openImageStudioTestDB(t)
	const user = 201

	first := newTestImage(t, user, ImageKindUpload, 10)
	duplicate := &UserImage{PublicId: "img_" + strings.Repeat("y", 20), UserId: user, Kind: ImageKindUpload, Format: "png", Sha256: first.Sha256, CreatedAt: 11}
	stored, existed, err := CreateUserImage(duplicate, 5)
	require.NoError(t, err)
	assert.True(t, existed)
	assert.Equal(t, first.PublicId, stored.PublicId)

	other := &UserImage{PublicId: "img_" + strings.Repeat("x", 20), UserId: 202, Kind: ImageKindUpload, Format: "png", Sha256: first.Sha256, CreatedAt: 12}
	_, existed, err = CreateUserImage(other, 5)
	require.NoError(t, err)
	assert.False(t, existed, "another user's identical upload is a separate image")

	for i := range 3 {
		img := &UserImage{PublicId: fmt.Sprintf("img_%020d", i), UserId: user, Kind: ImageKindGenerate, Format: "png", CreatedAt: 20}
		_, _, err := CreateUserImage(img, 4)
		require.NoError(t, err)
	}
	_, _, err = CreateUserImage(&UserImage{PublicId: "img_" + strings.Repeat("w", 20), UserId: user, Kind: ImageKindGenerate, Format: "png"}, 4)
	assert.ErrorIs(t, err, ErrImageLimitReached)
	count, err := CountUserImages(user)
	require.NoError(t, err)
	assert.EqualValues(t, 4, count)
}

func TestImageLinkRules(t *testing.T) {
	openImageStudioTestDB(t)
	const user, stranger = 301, 302
	mk := func() string { return newTestImage(t, user, ImageKindGenerate, 1).PublicId }
	a, b, c, d := mk(), mk(), mk(), mk()
	foreign := newTestImage(t, stranger, ImageKindGenerate, 1).PublicId

	require.NoError(t, DB.Create(&ImageGenerationTemplate{Id: 7, Title: "t", Prompt: "p", ImageUrl: "/image-samples/x.webp", Visible: true}).Error)
	require.NoError(t, DB.Create(&ImageGenerationTemplate{Id: 8, Title: "hidden", Prompt: "p", ImageUrl: "/image-samples/y.webp"}).Error)
	require.NoError(t, DB.Model(&ImageGenerationTemplate{}).Where("id = ?", 8).Update("visible", false).Error)

	violation := func(err error) ImageLinkViolation {
		var refused *ImageLinkError
		require.ErrorAs(t, err, &refused)
		return refused.Violation
	}

	sources, err := AddImageLink(user, a, b)
	require.NoError(t, err)
	assert.Equal(t, []string{a}, sources)
	_, err = AddImageLink(user, a, b)
	assert.Equal(t, ImageLinkDuplicate, violation(err))
	_, err = AddImageLink(user, a, a)
	assert.Equal(t, ImageLinkSelf, violation(err))
	_, err = AddImageLink(user, TemplateRef(7), TemplateRef(7))
	assert.Equal(t, ImageLinkSelf, violation(err))
	_, err = AddImageLink(user, a, foreign)
	assert.Equal(t, ImageLinkUnknown, violation(err), "another user's image is unknown")
	_, err = AddImageLink(user, a, "img_"+strings.Repeat("q", 20))
	assert.Equal(t, ImageLinkUnknown, violation(err))
	_, err = AddImageLink(user, TemplateRef(8), a)
	assert.Equal(t, ImageLinkUnknown, violation(err), "a hidden template is unknown")
	_, err = AddImageLink(user, "tpl_1; drop", a)
	assert.Equal(t, ImageLinkUnknown, violation(err))

	_, err = AddImageLink(user, b, c)
	require.NoError(t, err)
	_, err = AddImageLink(user, c, d)
	require.NoError(t, err)
	_, err = AddImageLink(user, d, a)
	assert.Equal(t, ImageLinkCycle, violation(err), "a → b → c → d → a")
	_, err = AddImageLink(user, c, a)
	assert.Equal(t, ImageLinkCycle, violation(err))
	_, err = AddImageLink(user, a, d)
	assert.NoError(t, err, "a diamond is not a cycle")

	// A showcase template can be the source of a user's image.
	sources, err = AddImageLink(user, TemplateRef(7), a)
	require.NoError(t, err)
	assert.Equal(t, []string{TemplateRef(7)}, sources)

	// At most 8 sources per target.
	target := mk()
	for range ImageLinkMaxSources {
		_, err = AddImageLink(user, mk(), target)
		require.NoError(t, err)
	}
	_, err = AddImageLink(user, mk(), target)
	assert.Equal(t, ImageLinkLimit, violation(err))

	remaining, err := RemoveImageLink(user, a, b)
	require.NoError(t, err)
	assert.Empty(t, remaining)
	_, err = RemoveImageLink(user, a, b)
	assert.NoError(t, err, "removing a missing link succeeds")
	_, err = AddImageLink(user, d, a)
	assert.Equal(t, ImageLinkCycle, violation(err), "a → d is still there")
	_, err = AddImageLink(user, b, a)
	assert.NoError(t, err, "b → a is fine once a → b is gone")

	links, err := GetImageLinks(user, []string{target})
	require.NoError(t, err)
	assert.Len(t, links, ImageLinkMaxSources)
}

// Two requests that would close a loop together: exactly one may win.
func TestImageLinkCycleRaceIsSerialized(t *testing.T) {
	openImageStudioTestDB(t)
	const user = 311
	a := newTestImage(t, user, ImageKindGenerate, 1).PublicId
	b := newTestImage(t, user, ImageKindGenerate, 1).PublicId

	var wg sync.WaitGroup
	results := make([]error, 2)
	for i, pair := range [][2]string{{a, b}, {b, a}} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, results[i] = AddImageLink(user, pair[0], pair[1])
		}()
	}
	wg.Wait()
	succeeded := 0
	for _, err := range results {
		if err == nil {
			succeeded++
			continue
		}
		var refused *ImageLinkError
		require.ErrorAs(t, err, &refused)
		assert.Equal(t, ImageLinkCycle, refused.Violation)
	}
	assert.Equal(t, 1, succeeded)
}

func TestImageCanvasNameRules(t *testing.T) {
	long60 := strings.Repeat("a", 60)
	emoji60 := strings.Repeat("😀", 60)
	cases := []struct {
		name, input string
		want        *string
		reason      string
	}{
		{"plain", "  My canvas  ", ptr("My canvas"), ""},
		{"all whitespace clears the name", " \t ", nil, ""},
		{"empty clears the name", "", nil, ""},
		{"60 code points", long60, &long60, ""},
		{"60 emoji are 60 code points", emoji60, &emoji60, ""},
		{"61 code points", long60 + "a", nil, "too_long"},
		{"61 emoji", emoji60 + "😀", nil, "too_long"},
		{"control character", "a\x00b", nil, "invalid_chars"},
		{"newline inside", "a\nb", nil, "invalid_chars"},
		{"bidi override", "abc‮def", nil, "invalid_chars"},
		{"bidi isolate", "abc⁦def", nil, "invalid_chars"},
		{"left-to-right mark", "abc‎def", nil, "invalid_chars"},
		{"NFC normalisation", "é", ptr("é"), ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, reason := ValidateImageCanvasName(tc.input)
			assert.Equal(t, tc.reason, reason)
			assert.Equal(t, tc.want, got)
		})
	}
}

func ptr[T any](v T) *T { return &v }

func TestImageCanvasLifecycle(t *testing.T) {
	openImageStudioTestDB(t)
	const user, stranger = 401, 402
	imgs := make([]string, 4)
	for i := range imgs {
		imgs[i] = newTestImage(t, user, ImageKindGenerate, int64(i+1)).PublicId
	}
	foreign := newTestImage(t, stranger, ImageKindGenerate, 1).PublicId

	first, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	assert.True(t, IsImageCanvasID(first.Id))
	assert.Equal(t, 0, first.ItemCount)
	assert.Nil(t, first.Name)
	again, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	assert.Equal(t, first.Id, again.Id, "the active canvas is stable")

	// Clear on an empty canvas reuses it: repeated clicks never pile up empty canvases.
	cleared, reused, err := ClearImageCanvas(user, first.Id)
	require.NoError(t, err)
	assert.True(t, reused)
	assert.Equal(t, first.Id, cleared.Id)

	// Members: duplicates in one call collapse, unknown or foreign references are refused.
	added, err := AddImageCanvasItems(user, first.Id, []string{imgs[0], imgs[1], imgs[0]})
	require.NoError(t, err)
	assert.Len(t, added, 2)
	added, err = AddImageCanvasItems(user, first.Id, []string{imgs[1]})
	require.NoError(t, err)
	assert.Empty(t, added, "already a member")
	var invalid *ImageCanvasInvalidError
	_, err = AddImageCanvasItems(user, first.Id, []string{imgs[2], foreign})
	require.ErrorAs(t, err, &invalid)
	assert.Equal(t, "unknown", invalid.Reason)
	_, err = AddImageCanvasItems(user, first.Id, nil)
	require.ErrorAs(t, err, &invalid)
	_, err = AddImageCanvasItems(user, first.Id, []string{"../x"})
	require.ErrorAs(t, err, &invalid)
	tooMany := make([]string, ImageCanvasAddMax+1)
	for i := range tooMany {
		tooMany[i] = fmt.Sprintf("img_%020d", i)
	}
	_, err = AddImageCanvasItems(user, first.Id, tooMany)
	require.ErrorAs(t, err, &invalid)
	_, err = AddImageCanvasItems(stranger, first.Id, []string{foreign})
	assert.ErrorIs(t, err, ErrImageCanvasNotFound, "another user's canvas is not found")

	loaded, err := GetImageCanvas(user, first.Id)
	require.NoError(t, err)
	assert.Equal(t, 2, loaded.ItemCount)
	require.NotNil(t, loaded.CoverImageRef)
	assert.Equal(t, imgs[1], *loaded.CoverImageRef, "the cover is the most recently added member")
	_, err = GetImageCanvas(stranger, first.Id)
	assert.ErrorIs(t, err, ErrImageCanvasNotFound)
	_, err = GetImageCanvas(user, "cnv_../../x")
	assert.ErrorIs(t, err, ErrImageCanvasNotFound)

	// Clear canvas with a stale canvas id conflicts and carries the server's canvas.
	_, _, err = ClearImageCanvas(user, "cnv_"+strings.Repeat("q", 20))
	var conflict *ImageCanvasConflictError
	require.ErrorAs(t, err, &conflict)
	assert.Equal(t, first.Id, conflict.Current.Id)
	_, _, err = ClearImageCanvas(user, "bad id")
	require.ErrorAs(t, err, &invalid)

	second, reused, err := ClearImageCanvas(user, first.Id)
	require.NoError(t, err)
	assert.False(t, reused)
	assert.NotEqual(t, first.Id, second.Id)
	_, _, err = ClearImageCanvas(user, first.Id)
	require.ErrorAs(t, err, &conflict, "the second tab still holds the old id")
	assert.Equal(t, second.Id, conflict.Current.Id)

	// Positions: range, pairing, reset, unknown members ignored, updated_at untouched.
	before, err := GetImageCanvas(user, first.Id)
	require.NoError(t, err)
	x, y, far := 10, -20, ImageCanvasCoordMax+1
	require.NoError(t, SaveImageCanvasPositions(user, first.Id, []ImageCanvasPosition{{ImageRef: imgs[0], X: &x, Y: &y}, {ImageRef: imgs[3], X: &x, Y: &y}}, false))
	for _, bad := range [][]ImageCanvasPosition{
		{{ImageRef: imgs[0], X: &far, Y: &y}},
		{{ImageRef: imgs[0], X: &x}},
		{{ImageRef: "nope", X: &x, Y: &y}},
	} {
		require.ErrorAs(t, SaveImageCanvasPositions(user, first.Id, bad, false), &invalid)
	}
	edge := ImageCanvasCoordMax
	require.NoError(t, SaveImageCanvasPositions(user, first.Id, []ImageCanvasPosition{{ImageRef: imgs[1], X: &edge, Y: &edge}}, false))
	after, err := GetImageCanvas(user, first.Id)
	require.NoError(t, err)
	assert.Equal(t, before.UpdatedAt, after.UpdatedAt)
	assert.Equal(t, &x, after.Items[0].X)
	assert.Equal(t, &edge, after.Items[1].Y)
	require.NoError(t, SaveImageCanvasPositions(user, first.Id, []ImageCanvasPosition{{ImageRef: imgs[0]}}, true))
	after, err = GetImageCanvas(user, first.Id)
	require.NoError(t, err)
	assert.Nil(t, after.Items[0].X, "reset cleared every position and the entry asked for automatic layout")
	assert.Nil(t, after.Items[1].X)

	// Rename: optimistic version, clearing, validation.
	name := "Dusk"
	renamed, err := RenameImageCanvas(user, first.Id, &name, first.Version)
	require.NoError(t, err)
	assert.Equal(t, first.Version+1, renamed.Version)
	require.NotNil(t, renamed.Name)
	_, err = RenameImageCanvas(user, first.Id, &name, first.Version)
	require.ErrorAs(t, err, &conflict)
	assert.Equal(t, renamed.Version, conflict.Current.Version)
	cleared2, err := RenameImageCanvas(user, first.Id, nil, renamed.Version)
	require.NoError(t, err)
	assert.Nil(t, cleared2.Name)

	// History: the active canvas leads; search matches names; paging is complete.
	named := "Harbour sketches"
	_, err = RenameImageCanvas(user, first.Id, &named, cleared2.Version)
	require.NoError(t, err)
	page, err := ListImageCanvases(user, "", "", 20)
	require.NoError(t, err)
	assert.Equal(t, second.Id, page.ActiveCanvasId)
	require.Len(t, page.Items, 2)
	assert.Equal(t, second.Id, page.Items[0].Id)
	assert.EqualValues(t, 2, page.Total)
	page, err = ListImageCanvases(user, "harbour", "", 20)
	require.NoError(t, err)
	require.Len(t, page.Items, 1)
	assert.Equal(t, first.Id, page.Items[0].Id)
	page, err = ListImageCanvases(user, "100%", "", 20)
	require.NoError(t, err)
	assert.Empty(t, page.Items, "LIKE metacharacters are literal")
	one, err := ListImageCanvases(user, "", "", 1)
	require.NoError(t, err)
	require.Len(t, one.Items, 1)
	require.NotNil(t, one.NextCursor)
	next, err := ListImageCanvases(user, "", *one.NextCursor, 1)
	require.NoError(t, err)
	require.Len(t, next.Items, 1)
	assert.Equal(t, first.Id, next.Items[0].Id)
	assert.Nil(t, next.NextCursor)
	_, err = ListImageCanvases(user, "", "garbage!", 5)
	require.ErrorAs(t, err, &invalid)

	// Opening another canvas deletes the previous active one when it is empty.
	opened, err := ActivateImageCanvas(user, first.Id)
	require.NoError(t, err)
	assert.Equal(t, first.Id, opened.Id)
	page, err = ListImageCanvases(user, "", "", 20)
	require.NoError(t, err)
	require.Len(t, page.Items, 1, "the empty canvas did not go to the history")
	_, err = ActivateImageCanvas(user, second.Id)
	assert.ErrorIs(t, err, ErrImageCanvasNotFound)

	// Deleting the active canvas opens another one, or creates an empty one.
	third, _, err := ClearImageCanvas(user, first.Id)
	require.NoError(t, err)
	activeID, err := DeleteImageCanvas(user, third.Id)
	require.NoError(t, err)
	assert.Equal(t, first.Id, activeID, "falls back to the most recently updated canvas")
	activeID, err = DeleteImageCanvas(user, first.Id)
	require.NoError(t, err)
	assert.NotEqual(t, first.Id, activeID)
	fresh, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	assert.Equal(t, activeID, fresh.Id)
	assert.Equal(t, 0, fresh.ItemCount)
	_, err = DeleteImageCanvas(user, first.Id)
	assert.ErrorIs(t, err, ErrImageCanvasNotFound)
	remaining, err := GetUserImage(user, imgs[0])
	require.NoError(t, err)
	assert.Equal(t, imgs[0], remaining.PublicId, "deleting a canvas never deletes images")

	// Removing a member that is not there succeeds.
	require.NoError(t, RemoveImageCanvasItem(user, fresh.Id, imgs[0]))
	require.ErrorIs(t, RemoveImageCanvasItem(user, "cnv_"+strings.Repeat("q", 20), imgs[0]), ErrImageCanvasNotFound)
}

func TestImageCanvasLimits(t *testing.T) {
	openImageStudioTestDB(t)
	const user = 411
	img := newTestImage(t, user, ImageKindGenerate, 1).PublicId

	// 1,000 members: fill one canvas directly, then one more must be refused.
	active, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	var canvas ImageCanvas
	require.NoError(t, DB.Where("public_id = ?", active.Id).First(&canvas).Error)
	items := make([]ImageCanvasItem, 0, ImageCanvasItemsMax)
	for i := range ImageCanvasItemsMax {
		items = append(items, ImageCanvasItem{CanvasId: canvas.Id, UserId: user, ImageRef: fmt.Sprintf("tpl_%d", i+1), AddedAt: 1})
	}
	require.NoError(t, DB.CreateInBatches(items, 200).Error)
	_, err = AddImageCanvasItems(user, active.Id, []string{img})
	assert.ErrorIs(t, err, ErrImageCanvasFull)
	require.NoError(t, RemoveImageCanvasItem(user, active.Id, "tpl_1"))
	added, err := AddImageCanvasItems(user, active.Id, []string{img})
	require.NoError(t, err)
	assert.Len(t, added, 1)

	// 200 canvases: with the 200th in place, Clear on a non-empty canvas is refused.
	canvases := make([]ImageCanvas, 0, ImageCanvasesMax-1)
	for i := range ImageCanvasesMax - 1 {
		canvases = append(canvases, ImageCanvas{PublicId: fmt.Sprintf("cnv_%020d", i), UserId: user, Version: 1, CreatedAt: 1, UpdatedAt: 1, LastOpenedAt: 1})
	}
	require.NoError(t, DB.CreateInBatches(canvases, 100).Error)
	_, _, err = ClearImageCanvas(user, active.Id)
	assert.ErrorIs(t, err, ErrImageCanvasLimit)
	page, err := ListImageCanvases(user, "", "", ImageCanvasListLimitMax)
	require.NoError(t, err)
	assert.EqualValues(t, ImageCanvasesMax, page.Total)
	assert.Equal(t, active.Id, page.Items[0].Id)
}

// Two tabs press "Clear canvas" together: only one new canvas may appear. On
// MySQL and PostgreSQL this proves the per-user row lock; SQLite serializes
// its writers by itself.
func TestImageCanvasConcurrentClear(t *testing.T) {
	openImageStudioTestDB(t)
	const user = 421
	img := newTestImage(t, user, ImageKindGenerate, 1).PublicId

	active, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	_, err = AddImageCanvasItems(user, active.Id, []string{img})
	require.NoError(t, err)

	const tabs = 6
	var wg sync.WaitGroup
	results := make([]error, tabs)
	reusedFlags := make([]bool, tabs)
	for i := range tabs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, reusedFlags[i], results[i] = ClearImageCanvas(user, active.Id)
		}()
	}
	wg.Wait()
	created, conflicts := 0, 0
	for i, err := range results {
		var conflict *ImageCanvasConflictError
		switch {
		case err == nil && !reusedFlags[i]:
			created++
		case err != nil:
			require.ErrorAs(t, err, &conflict)
			conflicts++
		}
	}
	assert.Equal(t, 1, created)
	assert.Equal(t, tabs-1, conflicts)
	var total int64
	require.NoError(t, DB.Model(&ImageCanvas{}).Where("user_id = ?", user).Count(&total).Error)
	assert.EqualValues(t, 2, total)

	// With an empty active canvas every tab reuses it.
	current, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	var reusedCount int
	var mu sync.Mutex
	for range tabs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, reused, err := ClearImageCanvas(user, current.Id)
			if err == nil && reused {
				mu.Lock()
				reusedCount++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	assert.Equal(t, tabs, reusedCount)
	require.NoError(t, DB.Model(&ImageCanvas{}).Where("user_id = ?", user).Count(&total).Error)
	assert.EqualValues(t, 2, total, "no extra empty canvases")

	// First-time users racing to create their state row end with one canvas.
	const newcomer = 422
	for i := range tabs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, results[i] = GetActiveImageCanvas(newcomer)
		}()
	}
	wg.Wait()
	for _, err := range results {
		require.NoError(t, err)
	}
	require.NoError(t, DB.Model(&ImageCanvas{}).Where("user_id = ?", newcomer).Count(&total).Error)
	assert.EqualValues(t, 1, total)
}

func newJobInput(user int, key string) ImageJobInput {
	return ImageJobInput{
		UserID: user, IdempotencyKey: key, Kind: ImageKindGenerate, Prompt: "a neutral test scene", Model: "test-image",
		Size: "1024x1024", Quality: "high", N: 1, UsingGroup: "default", NodeName: "node-a",
	}
}

func TestImageJobCreationRules(t *testing.T) {
	openImageStudioTestDB(t)
	const user, other = 601, 602

	in := newJobInput(user, "key-aaaaaaaa")
	first, created, err := CreateImageJob(in)
	require.NoError(t, err)
	require.True(t, created)
	assert.True(t, IsImageJobID(first.PublicId), first.PublicId)
	assert.Equal(t, ImageJobQueued, first.Status)

	// The same key with the same request is the same job; a changed request is refused.
	again, created, err := CreateImageJob(in)
	require.NoError(t, err)
	assert.False(t, created)
	assert.Equal(t, first.PublicId, again.PublicId)
	changed := in
	changed.Prompt = "another neutral test scene"
	_, _, err = CreateImageJob(changed)
	assert.ErrorIs(t, err, ErrImageJobIdempotency)
	// Keys are per user.
	otherJob, created, err := CreateImageJob(newJobInput(other, "key-aaaaaaaa"))
	require.NoError(t, err)
	assert.True(t, created)
	assert.NotEqual(t, first.PublicId, otherJob.PublicId)

	// Running-job limit counts queued and running jobs; replays still work at the limit.
	limited := newJobInput(user, "key-bbbbbbbb")
	limited.MaxRunning = 2
	_, _, err = CreateImageJob(limited)
	require.NoError(t, err)
	limited.IdempotencyKey = "key-cccccccc"
	_, _, err = CreateImageJob(limited)
	var rate *ImageJobRateError
	require.ErrorAs(t, err, &rate)
	assert.ErrorIs(t, err, ErrImageJobTooManyRunning)
	assert.Positive(t, rate.RetryAfter)
	limited.IdempotencyKey = "key-bbbbbbbb"
	_, created, err = CreateImageJob(limited)
	require.NoError(t, err)
	assert.False(t, created)

	// Jobs per minute, counted in the database, with the wait until a slot frees.
	const busy = 603
	perMinute := newJobInput(busy, "key-minute-1")
	perMinute.PerMinute = 2
	for _, key := range []string{"key-minute-1", "key-minute-2"} {
		perMinute.IdempotencyKey = key
		_, _, err = CreateImageJob(perMinute)
		require.NoError(t, err)
	}
	perMinute.IdempotencyKey = "key-minute-3"
	_, _, err = CreateImageJob(perMinute)
	require.ErrorAs(t, err, &rate)
	assert.ErrorIs(t, err, ErrImageJobRateLimited)
	assert.InDelta(t, ImageJobRateWindow, rate.RetryAfter, 2)
	require.NoError(t, DB.Model(&ImageJob{}).Where("user_id = ?", busy).Update("created_at", common.GetTimestamp()-ImageJobRateWindow-1).Error)
	_, created, err = CreateImageJob(perMinute)
	require.NoError(t, err)
	assert.True(t, created)

	// Capacity counts stored images plus the images of jobs still in flight.
	const small = 604
	newTestImage(t, small, ImageKindGenerate, 1000)
	capacity := newJobInput(small, "key-cap-0001")
	capacity.MaxImages, capacity.N = 4, 2
	_, _, err = CreateImageJob(capacity)
	require.NoError(t, err)
	capacity.IdempotencyKey = "key-cap-0002"
	_, _, err = CreateImageJob(capacity)
	assert.ErrorIs(t, err, ErrImageLimitReached)
	capacity.IdempotencyKey, capacity.N = "key-cap-0003", 1
	_, _, err = CreateImageJob(capacity)
	require.NoError(t, err)

	// A canvas of another user (or one that is gone) is treated like no canvas
	// at all, so nothing reveals it exists; the user's own is accepted.
	foreign, err := GetActiveImageCanvas(other)
	require.NoError(t, err)
	own, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	onCanvas := newJobInput(user, "key-canvas-1")
	onCanvas.CanvasPublicID = foreign.Id
	fallback, _, err := CreateImageJob(onCanvas)
	require.NoError(t, err)
	activeIDs, err := GetImageCanvasPublicIDs(user, []int{fallback.CanvasId})
	require.NoError(t, err)
	assert.Equal(t, own.Id, activeIDs[fallback.CanvasId], "an unknown canvas falls back to the active one")
	onCanvas.IdempotencyKey = "key-canvas-1b"
	onCanvas.CanvasPublicID = own.Id
	job, _, err := CreateImageJob(onCanvas)
	require.NoError(t, err)
	ids, err := GetImageCanvasPublicIDs(user, []int{job.CanvasId})
	require.NoError(t, err)
	assert.Equal(t, own.Id, ids[job.CanvasId])
	// Without a canvas id the active canvas at submission is used.
	implicit, _, err := CreateImageJob(newJobInput(user, "key-canvas-2"))
	require.NoError(t, err)
	assert.Equal(t, job.CanvasId, implicit.CanvasId)
}

func TestOpeningACanvasKeepsAnEmptyOneWithAJobInFlight(t *testing.T) {
	openImageStudioTestDB(t)
	const user = 661
	empty, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	job, _, err := CreateImageJob(newJobInput(user, "key-keep-0001"))
	require.NoError(t, err)
	otherRow, err := createEmptyImageCanvas(DB, user, common.GetTimestamp())
	require.NoError(t, err)
	other := struct{ Id string }{otherRow.PublicId}

	// Another canvas is opened while the job still targets the empty one.
	_, err = ActivateImageCanvas(user, other.Id)
	require.NoError(t, err)
	_, err = GetImageCanvas(user, empty.Id)
	require.NoError(t, err, "the empty canvas of a queued job is kept")

	// Once the job is over it is an ordinary empty canvas again.
	require.NoError(t, DB.Model(&ImageJob{}).Where("id = ?", job.Id).Update("status", ImageJobFailed).Error)
	_, err = ActivateImageCanvas(user, empty.Id)
	require.NoError(t, err)
	third, err := createEmptyImageCanvas(DB, user, common.GetTimestamp())
	require.NoError(t, err)
	_, err = ActivateImageCanvas(user, third.PublicId)
	require.NoError(t, err)
	_, err = GetImageCanvas(user, empty.Id)
	assert.ErrorIs(t, err, ErrImageCanvasNotFound)
}

func TestImageJobLimitHoldsUnderConcurrency(t *testing.T) {
	openImageStudioTestDB(t)
	const user, attempts = 611, 8
	results := make([]error, attempts)
	var wg sync.WaitGroup
	for i := range attempts {
		wg.Add(1)
		go func() {
			defer wg.Done()
			in := newJobInput(user, fmt.Sprintf("key-race-%04d", i))
			in.MaxRunning, in.PerMinute = 3, 100
			_, _, results[i] = CreateImageJob(in)
		}()
	}
	wg.Wait()
	accepted := 0
	for _, err := range results {
		if err == nil {
			accepted++
			continue
		}
		assert.ErrorIs(t, err, ErrImageJobTooManyRunning)
	}
	assert.Equal(t, 3, accepted)
}

func TestImageJobLifecycle(t *testing.T) {
	openImageStudioTestDB(t)
	const user, other = 621, 622

	queued, _, err := CreateImageJob(newJobInput(user, "key-life-0001"))
	require.NoError(t, err)

	// Claiming wins once.
	claimed, err := ClaimImageJob(queued.PublicId, "node-a")
	require.NoError(t, err)
	assert.True(t, claimed)
	claimed, err = ClaimImageJob(queued.PublicId, "node-b")
	require.NoError(t, err)
	assert.False(t, claimed)

	// A running job cannot be canceled (D4); a queued one can, canceling twice is
	// fine, and a canceled job cannot be claimed.
	_, err = CancelQueuedImageJob(user, queued.PublicId)
	assert.ErrorIs(t, err, ErrImageJobAlreadyRunning)
	second, _, err := CreateImageJob(newJobInput(user, "key-life-0002"))
	require.NoError(t, err)
	canceled, err := CancelQueuedImageJob(user, second.PublicId)
	require.NoError(t, err)
	assert.Equal(t, ImageJobCanceled, canceled.Status)
	_, err = CancelQueuedImageJob(user, second.PublicId)
	require.NoError(t, err)
	claimed, err = ClaimImageJob(second.PublicId, "node-a")
	require.NoError(t, err)
	assert.False(t, claimed)

	// Another user's job and a malformed id are both "not found".
	_, err = GetImageJob(other, queued.PublicId)
	assert.ErrorIs(t, err, ErrImageJobNotFound)
	_, err = CancelQueuedImageJob(other, queued.PublicId)
	assert.ErrorIs(t, err, ErrImageJobNotFound)
	_, err = GetImageJob(user, "job_x'; DROP TABLE image_jobs;--")
	assert.ErrorIs(t, err, ErrImageJobNotFound)

	// Failing keeps the billing facts; a finished job cannot be failed again or canceled.
	quota := 123
	ok, err := FailImageJob(queued.PublicId, ImageFailureStorage, "req-1", &quota)
	require.NoError(t, err)
	assert.True(t, ok)
	ok, err = FailImageJob(queued.PublicId, ImageFailureUpstream, "", nil)
	require.NoError(t, err)
	assert.False(t, ok)
	failed, err := GetImageJob(user, queued.PublicId)
	require.NoError(t, err)
	assert.Equal(t, ImageFailureStorage, failed.FailureReason)
	assert.Equal(t, "req-1", failed.RequestId)
	require.NotNil(t, failed.Quota)
	assert.Equal(t, 123, *failed.Quota)
	_, err = CancelQueuedImageJob(user, queued.PublicId)
	assert.ErrorIs(t, err, ErrImageJobFinished)

	// The active list holds in-flight jobs and recently finished ones only.
	old, _, err := CreateImageJob(newJobInput(user, "key-life-0003"))
	require.NoError(t, err)
	require.NoError(t, DB.Model(&ImageJob{}).Where("public_id = ?", old.PublicId).
		Updates(map[string]any{"status": ImageJobSucceeded, "finished_at": common.GetTimestamp() - ImageJobRecentWindow - 5}).Error)
	live, _, err := CreateImageJob(newJobInput(user, "key-life-0004"))
	require.NoError(t, err)
	list, err := ListActiveImageJobs(user)
	require.NoError(t, err)
	got := []string{}
	for _, job := range list {
		got = append(got, job.PublicId)
	}
	assert.Equal(t, []string{live.PublicId, second.PublicId, queued.PublicId}, got)
}

func TestImageJobReaperOnlyTakesDeadRunners(t *testing.T) {
	openImageStudioTestDB(t)
	const user, timeout = 631, 300
	now := common.GetTimestamp()
	seed := func(key, status string, heartbeat, created int64) *ImageJob {
		job, _, err := CreateImageJob(newJobInput(user, key))
		require.NoError(t, err)
		require.NoError(t, DB.Model(&ImageJob{}).Where("id = ?", job.Id).
			Updates(map[string]any{"status": status, "heartbeat_at": heartbeat, "created_at": created}).Error)
		return job
	}
	dead := seed("key-reap-0001", ImageJobRunning, now-ImageJobRunningStale-5, now-1000) // a crashed runner is freed after a minute, not after the job timeout
	slow := seed("key-reap-0002", ImageJobRunning, now-30, now-1000)                     // slow but still heartbeating
	fresh := seed("key-reap-0003", ImageJobRunning, now, now-1000)
	stuck := seed("key-reap-0004", ImageJobQueued, 0, now-timeout-ImageJobReapGrace-5)
	waiting := seed("key-reap-0005", ImageJobQueued, 0, now-10)
	finished := seed("key-reap-0006", ImageJobSucceeded, 0, now-5000)

	reaped, err := ReapImageJobs(timeout)
	require.NoError(t, err)
	assert.EqualValues(t, 2, reaped)
	state := func(job *ImageJob) (string, string) {
		got, err := GetImageJob(user, job.PublicId)
		require.NoError(t, err)
		return got.Status, got.FailureReason
	}
	for _, job := range []*ImageJob{dead, stuck} {
		status, reason := state(job)
		assert.Equal(t, ImageJobFailed, status)
		assert.Equal(t, ImageFailureInterrupted, reason)
	}
	for job, want := range map[*ImageJob]string{slow: ImageJobRunning, fresh: ImageJobRunning, waiting: ImageJobQueued, finished: ImageJobSucceeded} {
		status, _ := state(job)
		assert.Equal(t, want, status)
	}
	reaped, err = ReapImageJobs(timeout)
	require.NoError(t, err)
	assert.Zero(t, reaped, "idempotent")
	inFlight, err := HasInFlightImageJobs()
	require.NoError(t, err)
	assert.True(t, inFlight)
}

func TestImageJobPromptsDoNotOutliveTheirImagesOrRetention(t *testing.T) {
	openImageStudioTestDB(t)
	const user, other = 641, 642
	now := common.GetTimestamp()
	img := newTestImage(t, user, ImageKindGenerate, now)
	untouched := newTestImage(t, user, ImageKindGenerate, now)
	seed := func(owner int, key, status string, refs []string, finishedAt int64) *ImageJob {
		job, _, err := CreateImageJob(newJobInput(owner, key))
		require.NoError(t, err)
		encoded, err := common.Marshal(refs)
		require.NoError(t, err)
		require.NoError(t, DB.Model(&ImageJob{}).Where("id = ?", job.Id).
			Updates(map[string]any{"status": status, "result_refs": string(encoded), "finished_at": finishedAt}).Error)
		return job
	}
	deleted := seed(user, "key-scrub-0001", ImageJobSucceeded, []string{img.PublicId}, now)
	kept := seed(user, "key-scrub-0002", ImageJobSucceeded, []string{untouched.PublicId}, now)
	prompt := func(owner int, job *ImageJob) string {
		got, err := GetImageJob(owner, job.PublicId)
		require.NoError(t, err)
		return string(got.Prompt)
	}

	_, err := DeleteUserImages(user, []string{img.PublicId})
	require.NoError(t, err)
	assert.Empty(t, prompt(user, deleted), "deleting the image blanks the prompt kept with its job")
	assert.NotEmpty(t, prompt(user, kept))

	old := seed(user, "key-purge-0001", ImageJobFailed, nil, now-ImageJobRetention-10)
	recent := seed(other, "key-purge-0002", ImageJobFailed, nil, now-100)
	running := seed(other, "key-purge-0003", ImageJobRunning, nil, 0)
	purged, err := PurgeFinishedImageJobs()
	require.NoError(t, err)
	assert.EqualValues(t, 1, purged)
	_, err = GetImageJob(user, old.PublicId)
	assert.ErrorIs(t, err, ErrImageJobNotFound)
	for _, job := range []*ImageJob{recent, running} {
		_, err = GetImageJob(other, job.PublicId)
		assert.NoError(t, err)
	}
}

func TestDeleteUserImageStudioDataRemovesEverythingOfOneUser(t *testing.T) {
	openImageStudioTestDB(t)
	const gone, stays = 651, 652
	for _, user := range []int{gone, stays} {
		img := newTestImage(t, user, ImageKindGenerate, 1000)
		require.NoError(t, DB.Create(&ImageLink{UserId: user, FromRef: img.PublicId, ToRef: "tpl_1", CreatedAt: 1}).Error)
		_, _, err := CreateImageJob(newJobInput(user, "key-wipe-0001"))
		require.NoError(t, err)
		_, err = GetActiveImageCanvas(user)
		require.NoError(t, err)
	}
	var removed []UserImage
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
		var err error
		removed, err = deleteUserImageStudioDataWithTx(tx, gone)
		return err
	}))
	assert.Len(t, removed, 1, "the caller gets the images whose stored files it must delete")
	for _, table := range []any{&UserImage{}, &ImageLink{}, &ImageCanvas{}, &ImageCanvasState{}, &ImageJob{}} {
		var leftover, other int64
		require.NoError(t, DB.Model(table).Where("user_id = ?", gone).Count(&leftover).Error)
		require.NoError(t, DB.Model(table).Where("user_id = ?", stays).Count(&other).Error)
		assert.Zero(t, leftover, "%T", table)
		assert.NotZero(t, other, "%T keeps the other user's rows", table)
	}
}

func TestStorageLocationCannotMoveUnderStoredImages(t *testing.T) {
	openImageStudioTestDB(t)
	setting := operation_setting.GetImageStudioSetting()
	previous := *setting
	t.Cleanup(func() { *setting = previous })
	setting.LocalDir, setting.S3Bucket = "image-studio", "bucket-a"
	localDir, bucket := operation_setting.ImageStudioOptionPrefix+"local_dir", operation_setting.ImageStudioOptionPrefix+"s3_bucket"

	assert.NoError(t, validateOptionValue(localDir, "elsewhere"), "no images yet: free to change")
	newTestImage(t, 671, ImageKindGenerate, 1000) // stored with the local driver
	assert.Error(t, validateOptionValue(localDir, "elsewhere"), "images would become unreachable")
	assert.NoError(t, validateOptionValue(localDir, "image-studio"), "saving the same value is fine")
	assert.NoError(t, validateOptionValue(bucket, "bucket-b"), "no image uses S3, so the bucket is free")
}

func TestStorageDriverNeedsConfiguredS3(t *testing.T) {
	setting := operation_setting.GetImageStudioSetting()
	previous := *setting
	t.Cleanup(func() { *setting = previous })
	setting.StorageDriver, setting.S3Bucket, setting.S3AccessKeyID, setting.S3Secret = operation_setting.ImageStudioStorageLocal, "", "", ""
	prefix := operation_setting.ImageStudioOptionPrefix
	secretKey := operation_setting.ImageStudioS3SecretOptionKey

	assert.Error(t, validateImageStudioStorageReady(map[string]string{prefix + "storage_driver": "s3"}), "S3 without bucket and credentials would bill and then fail")
	assert.NoError(t, validateImageStudioStorageReady(map[string]string{prefix + "s3_bucket": "my-bucket"}), "preparing S3 while it is not active is fine")
	assert.NoError(t, validateImageStudioStorageReady(map[string]string{
		prefix + "storage_driver": "s3", prefix + "s3_bucket": "my-bucket", prefix + "s3_access_key_id": "AKIA", secretKey: "secret",
	}), "a bulk save can switch the driver and fill the fields at once")

	// Live S3: its fields cannot be blanked, and unrelated saves are not checked.
	setting.StorageDriver, setting.S3Bucket, setting.S3AccessKeyID, setting.S3Secret = operation_setting.ImageStudioStorageS3, "my-bucket", "AKIA", "secret"
	assert.Error(t, validateImageStudioStorageReady(map[string]string{prefix + "s3_bucket": ""}))
	assert.NoError(t, validateImageStudioStorageReady(map[string]string{secretKey: ""}), "an empty secret keeps the stored one")
	assert.NoError(t, validateImageStudioStorageReady(map[string]string{prefix + "storage_driver": "local", prefix + "s3_bucket": ""}))
	setting.S3Bucket = ""
	assert.NoError(t, validateImageStudioStorageReady(map[string]string{prefix + "max_prompt_chars": "100"}), "unrelated options never fail on storage")
}

func TestSplitImageQuota(t *testing.T) {
	total := func(v int) *int { return &v }
	values := func(shares []*int) []int {
		out := []int{}
		for _, share := range shares {
			require.NotNil(t, share)
			out = append(out, *share)
		}
		return out
	}
	assert.Equal(t, []int{20001, 20000}, values(SplitImageQuota(total(40001), 2)))
	assert.Equal(t, []int{4, 3, 3}, values(SplitImageQuota(total(10), 3)))
	assert.Equal(t, []int{0, 0}, values(SplitImageQuota(total(0), 2)), "a known zero stays zero")
	assert.Equal(t, []int{7}, values(SplitImageQuota(total(7), 1)))
	for _, share := range SplitImageQuota(nil, 3) {
		assert.Nil(t, share, "an unknown charge is never shown as zero")
	}
	negative := SplitImageQuota(total(-5), 2)
	require.Len(t, negative, 2)
	assert.Nil(t, negative[0])
}

func preparedJobImage(t *testing.T, user int) UserImage {
	t.Helper()
	id, err := NewImagePublicID("img_")
	require.NoError(t, err)
	quota := 5
	return UserImage{
		PublicId: id, UserId: user, Kind: ImageKindEdit, Prompt: "a neutral test scene", Model: "test-image",
		Size: "1024x1024", Quality: "high", Width: 64, Height: 64, Format: "png", Bytes: 10,
		Sha256: strings.Repeat("b", 64), StorageDriver: "local", StorageKey: "1/2026/12/" + id + ".png", Quota: &quota,
	}
}

func TestCompleteImageJob(t *testing.T) {
	openImageStudioTestDB(t)
	const user = 641
	source := newTestImage(t, user, ImageKindUpload, 1000)
	canvas, err := GetActiveImageCanvas(user)
	require.NoError(t, err)

	in := newJobInput(user, "key-done-0001")
	in.Kind, in.SourceRef = ImageKindEdit, source.PublicId
	job, _, err := CreateImageJob(in)
	require.NoError(t, err)
	claimed, err := ClaimImageJob(job.PublicId, "node-a")
	require.NoError(t, err)
	require.True(t, claimed)

	quota := 10
	first, second := preparedJobImage(t, user), preparedJobImage(t, user)
	done, err := CompleteImageJob(user, job.PublicId, ImageJobOutcome{Images: []UserImage{first, second}, RequestID: "req-9", Quota: &quota})
	require.NoError(t, err)
	assert.Equal(t, ImageJobSucceeded, done.Status)
	assert.Equal(t, []string{first.PublicId, second.PublicId}, done.ResultRefList())
	assert.Equal(t, "req-9", done.RequestId)
	require.NotNil(t, done.Quota)
	assert.Equal(t, 10, *done.Quota)

	stored, err := GetUserImage(user, first.PublicId)
	require.NoError(t, err)
	assert.Equal(t, job.PublicId, stored.JobPublicId)
	assert.Equal(t, "req-9", stored.RequestId)
	links, err := GetImageLinks(user, []string{first.PublicId, second.PublicId})
	require.NoError(t, err)
	assert.Equal(t, []ImageLinkPair{{FromRef: source.PublicId, ToRef: first.PublicId}, {FromRef: source.PublicId, ToRef: second.PublicId}}, links)
	full, err := GetImageCanvas(user, canvas.Id)
	require.NoError(t, err)
	members := []string{}
	for _, item := range full.Items {
		members = append(members, item.ImageRef)
	}
	assert.ElementsMatch(t, []string{source.PublicId, first.PublicId, second.PublicId}, members)

	// A finished job is not completed twice, and a refused attempt leaves no rows.
	extra := preparedJobImage(t, user)
	_, err = CompleteImageJob(user, job.PublicId, ImageJobOutcome{Images: []UserImage{extra}})
	assert.ErrorIs(t, err, ErrImageJobFinished)
	_, err = GetUserImage(user, extra.PublicId)
	assert.ErrorIs(t, err, ErrImageNotFound)
	_, err = CompleteImageJob(user+1, job.PublicId, ImageJobOutcome{Images: []UserImage{extra}})
	assert.Error(t, err, "another user cannot complete the job")

	// A job the reaper already marked interrupted still saves a late, paid result.
	late, _, err := CreateImageJob(newJobInput(user, "key-done-0002"))
	require.NoError(t, err)
	_, err = ClaimImageJob(late.PublicId, "node-a")
	require.NoError(t, err)
	_, err = FailImageJob(late.PublicId, ImageFailureInterrupted, "", nil)
	require.NoError(t, err)
	recovered, err := CompleteImageJob(user, late.PublicId, ImageJobOutcome{Images: []UserImage{preparedJobImage(t, user)}, RequestID: "req-10"})
	require.NoError(t, err)
	assert.Equal(t, ImageJobSucceeded, recovered.Status)
	assert.Empty(t, recovered.FailureReason)
}

func TestCompleteImageJobWithCanvasGoneOrFull(t *testing.T) {
	openImageStudioTestDB(t)
	const user = 651
	start := func(key string) *ImageJob {
		job, _, err := CreateImageJob(newJobInput(user, key))
		require.NoError(t, err)
		_, err = ClaimImageJob(job.PublicId, "node-a")
		require.NoError(t, err)
		return job
	}

	// The canvas was deleted while the job ran: the result is kept in the library.
	gone, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	job := start("key-gone-0001")
	require.NoError(t, DB.Where("public_id = ?", gone.Id).Delete(&ImageCanvas{}).Error)
	image := preparedJobImage(t, user)
	done, err := CompleteImageJob(user, job.PublicId, ImageJobOutcome{Images: []UserImage{image}})
	require.NoError(t, err)
	assert.Equal(t, ImageJobSucceeded, done.Status)
	_, err = GetUserImage(user, image.PublicId)
	require.NoError(t, err)

	// A full canvas is skipped the same way.
	require.NoError(t, DB.Where("user_id = ?", user).Delete(&ImageCanvasState{}).Error)
	active, err := GetActiveImageCanvas(user)
	require.NoError(t, err)
	job = start("key-full-0001")
	var internal ImageCanvas
	require.NoError(t, DB.Where("public_id = ?", active.Id).First(&internal).Error)
	items := make([]ImageCanvasItem, 0, ImageCanvasItemsMax)
	for i := range ImageCanvasItemsMax {
		items = append(items, ImageCanvasItem{CanvasId: internal.Id, ImageRef: fmt.Sprintf("tpl_%d", i+1), UserId: user})
	}
	require.NoError(t, DB.CreateInBatches(&items, 200).Error)
	image = preparedJobImage(t, user)
	done, err = CompleteImageJob(user, job.PublicId, ImageJobOutcome{Images: []UserImage{image}})
	require.NoError(t, err)
	assert.Equal(t, ImageJobSucceeded, done.Status)
	var members int64
	require.NoError(t, DB.Model(&ImageCanvasItem{}).Where("canvas_id = ?", internal.Id).Count(&members).Error)
	assert.EqualValues(t, ImageCanvasItemsMax, members)
}
