"""Real-Alembic regression coverage for the Phase 4 compatibility boundary.

These tests intentionally never use ``drop_all``/``create_all``.  They start
from revision 04 or revision 05 so a mapped future column can only be reached
through the production readiness guard.
"""

from datetime import date

import pytest
from flask_migrate import upgrade
from sqlalchemy import text

from app import create_app
from config import TestingConfig
from extensions import db
from media_processing import create_media, save_media_and_start
from migration_bootstrap import MIGRATIONS_DIRECTORY, create_migration_app, phase4_metadata
from models import (
    Announcement, AppUser, BandMembership, Comment, GalleryImage, Media,
    MediaVote, MultipartUploadSession, PersonalLog,
    PersonalLogMultipartUploadSession, Rehearsal, Song, SongSuggestion, SongVote,
)
from tenant_backfill import TenantBackfillError, _canonical_key, apply, plan, _validate_relationships


def _url(path):
    return f"sqlite:///{path.as_posix()}"


def _migration_app(path):
    return create_migration_app(_url(path))


def _runtime_config(path):
    return type('Phase4RuntimeConfig', (TestingConfig,), {
        'SQLALCHEMY_DATABASE_URI': _url(path),
        'SUPABASE_AUTH_ENABLED': False,
    })


def _dispose(app):
    with app.app_context():
        db.session.remove()
        db.engine.dispose()


def _upgrade(path, revision):
    app = _migration_app(path)
    try:
        with app.app_context():
            upgrade(revision=revision, directory=str(MIGRATIONS_DIRECTORY))
    finally:
        _dispose(app)


_V1_READS = ('/', '/songs', '/rehearsals', '/members', '/gallery', '/announcement', '/suggestions')
_V1_WRITES = (
    ('/songs', {'title': 'blocked', 'artist': 'blocked'}),
    ('/rehearsals', {'title': 'blocked', 'date': '2026-01-01'}),
    ('/members', {'name': 'blocked', 'instrument': 'guitar'}),
    ('/suggestions', {'title': 'blocked', 'artist': 'blocked', 'link': 'https://example.test'}),
)


@pytest.mark.parametrize('revision', ('20260916_04', '20260916_05'))
def test_phase4_schema_boundary_never_blocks_normal_cors_preflight(tmp_path, monkeypatch, revision):
    """OPTIONS must remain a browser transport concern, not a tenant write."""
    path = tmp_path / f'{revision}.db'
    _upgrade(path, revision)
    origin = 'https://band-archive.pages.dev'
    monkeypatch.setenv('CORS_ALLOWED_ORIGINS', origin)

    class BrowserConfig(_runtime_config(path)):
        DEBUG = False

    runtime = create_app(BrowserConfig, start_worker=False)
    try:
        response = runtime.test_client().options('/songs', headers={
            'Origin': origin,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type,x-voter-id',
        })
        assert response.status_code == 200
        assert response.headers['Access-Control-Allow-Origin'] == origin
        allowed_headers = {
            item.strip().lower()
            for item in response.headers['Access-Control-Allow-Headers'].split(',')
        }
        assert {'content-type', 'x-voter-id'} <= allowed_headers
        assert 'POST' in response.headers['Access-Control-Allow-Methods']
    finally:
        _dispose(runtime)


def test_revision_four_blocks_every_orm_backed_v1_read_and_write_without_mutation(tmp_path):
    path = tmp_path / 'revision-four.db'
    _upgrade(path, '20260916_04')
    runtime = create_app(_runtime_config(path), start_worker=False)
    try:
        client = runtime.test_client()
        for endpoint in _V1_READS:
            response = client.get(endpoint)
            assert response.status_code == 503
            assert response.get_json()['error'] == 'tenant_schema_unavailable'
        with runtime.app_context():
            before = db.session.execute(text('SELECT count(*) FROM song')).scalar_one()
        for endpoint, payload in _V1_WRITES:
            response = client.post(endpoint, json=payload)
            assert response.status_code == 503
            assert response.get_json()['error'] == 'tenant_schema_unavailable'
        with runtime.app_context():
            assert db.session.execute(text('SELECT count(*) FROM song')).scalar_one() == before
    finally:
        _dispose(runtime)


def test_revision_five_fails_closed_until_legacy_scope_is_backfilled(tmp_path):
    path = tmp_path / 'revision-five-unbackfilled.db'
    _upgrade(path, '20260916_05')
    runtime = create_app(_runtime_config(path), start_worker=False)
    try:
        client = runtime.test_client()
        read = client.get('/songs')
        assert read.status_code == 503
        assert read.get_json()['error'] == 'tenant_schema_unavailable'
        for endpoint, payload in _V1_WRITES:
            response = client.post(endpoint, json=payload)
            assert response.status_code == 503
            assert response.get_json()['error'] == 'tenant_schema_unavailable'
        with runtime.app_context():
            assert db.session.execute(text('SELECT count(*) FROM song')).scalar_one() == 0
            assert db.session.execute(text('SELECT count(*) FROM band')).scalar_one() == 0
    finally:
        _dispose(runtime)


def test_backfill_dry_plan_is_byte_stable_validates_before_success_and_apply_rolls_back(tmp_path, monkeypatch):
    path = tmp_path / 'backfill-plan.db'
    _upgrade(path, '20260916_05')
    app = _migration_app(path)
    try:
        with app.app_context():
            before = path.read_bytes()
            with db.engine.connect() as connection:
                first = plan(connection)
                second = plan(connection)
            assert first == second
            assert path.read_bytes() == before

            called = []
            import tenant_backfill
            original = tenant_backfill._validate_relationships

            def observed(connection, band_id):
                called.append(band_id)
                return original(connection, band_id)

            monkeypatch.setattr(tenant_backfill, '_validate_relationships', observed)
            with db.engine.begin() as connection:
                report = apply(connection)
                assert report['status'] == 'validated'
            assert called, 'apply must validate relationships before it reports success'

            # A failed operator transaction must leave no ambiguous marker.
            with db.engine.begin() as connection:
                connection.execute(text("DELETE FROM tenant_backfill_state"))
                connection.execute(text("DELETE FROM band WHERE is_legacy_import = 1"))
            connection = db.engine.connect()
            transaction = connection.begin()
            try:
                apply(connection)
                transaction.rollback()
            finally:
                connection.close()
            with db.engine.connect() as connection:
                assert connection.execute(text('SELECT count(*) FROM band')).scalar_one() == 0
                assert connection.execute(text('SELECT count(*) FROM tenant_backfill_state')).scalar_one() == 0
    finally:
        _dispose(app)


def test_backfill_records_provable_legacy_sheet_music_key_without_storage_io(tmp_path):
    """The historic song upload route stored sheets below ``media/``."""
    path = tmp_path / 'sheet-music-key.db'
    _upgrade(path, '20260916_05')
    app = _migration_app(path)
    try:
        with app.app_context(), db.engine.begin() as connection:
            connection.execute(text(
                "INSERT INTO song (title, artist, sheet_music, upvote_count, downvote_count, vote_score) "
                "VALUES ('song', 'artist', 'sheet.pdf', 0, 0, 0)"
            ))
            apply(connection)
            assert connection.execute(text(
                "SELECT sheet_music_object_key FROM song WHERE sheet_music = 'sheet.pdf'"
            )).scalar_one() == 'media/sheet.pdf'
    finally:
        _dispose(app)


@pytest.mark.parametrize(
    ('value', 'prefix'),
    [
        ('gallery/./photo.png', 'gallery'),
        ('media/foo/./bar', 'media'),
        ('gallery/../photo.png', 'gallery'),
        ('gallery/%2e/photo.png', 'gallery'),
        ('gallery/%252e/photo.png', 'gallery'),
        ('gallery//photo.png', 'gallery'),
        ('gallery/photo.png/', 'gallery'),
    ],
)
def test_canonical_key_refuses_dot_segments_and_noncanonical_separators(value, prefix):
    unresolved = []
    assert _canonical_key(value, prefix, 'fixture', unresolved) is None
    assert unresolved


def test_canonical_key_keeps_safe_unicode_and_spaces_as_stored():
    unresolved = []
    assert _canonical_key('한글 사진.png', 'gallery', 'fixture', unresolved) == 'gallery/한글 사진.png'
    assert not unresolved


def _backfilled_runtime(path):
    _upgrade(path, '20260916_05')
    migration = _migration_app(path)
    try:
        with migration.app_context(), db.engine.begin() as connection:
            apply(connection)
    finally:
        _dispose(migration)
    return create_app(_runtime_config(path), start_worker=False)


def _insert_legacy_song_core():
    """Insert only v05 columns; Song's current ORM mapping is newer."""
    legacy_band_id = db.session.execute(text(
        'SELECT id FROM band WHERE is_legacy_import = 1'
    )).scalar_one()
    song_id = db.session.execute(text(
        'INSERT INTO song (band_id, visibility, title, artist) '
        "VALUES (:band_id, 'PUBLIC', 'song', 'artist') RETURNING id"
    ), {'band_id': legacy_band_id}).scalar_one()
    return song_id, legacy_band_id


def _insert_other_band(slug):
    band_table = phase4_metadata().tables['band']
    return db.session.execute(band_table.insert().values(
        name='other', slug=slug, default_visibility='PUBLIC', storage_quota_bytes=1,
    ).returning(band_table.c.id)).scalar_one()


def _insert_legacy_member_core():
    """Insert only v05 columns; Member's current ORM mapping is newer."""
    legacy_band_id = db.session.execute(text(
        'SELECT id FROM band WHERE is_legacy_import = 1'
    )).scalar_one()
    return db.session.execute(text(
        'INSERT INTO member (band_id, name, instrument) '
        "VALUES (:band_id, 'member', 'bass') RETURNING id"
    ), {'band_id': legacy_band_id}).scalar_one()


def _insert_legacy_rehearsal_core(song_id):
    """Build the frozen v05 graph without loading the newer Rehearsal mapper."""
    legacy_band_id = db.session.execute(text(
        'SELECT id FROM band WHERE is_legacy_import = 1'
    )).scalar_one()
    rehearsal_id = db.session.execute(text(
        'INSERT INTO rehearsal (band_id, visibility, title, date) '
        "VALUES (:band_id, 'PUBLIC', 'rehearsal', '2026-01-01') RETURNING id"
    ), {'band_id': legacy_band_id}).scalar_one()
    db.session.execute(text(
        'INSERT INTO rehearsal_songs (rehearsal_id, song_id) VALUES (:rehearsal_id, :song_id)'
    ), {'rehearsal_id': rehearsal_id, 'song_id': song_id})
    return rehearsal_id


def test_current_head_rehearsal_orm_writer_assigns_legacy_scope_visibility_and_relation(tmp_path):
    """Keep real ORM hook coverage on the schema that contains every mapped column."""
    path = tmp_path / 'head-rehearsal-writer.db'
    _upgrade(path, '20260916_05')
    migration = _migration_app(path)
    try:
        with migration.app_context():
            with db.engine.begin() as connection:
                apply(connection)
            upgrade(revision='head', directory=str(MIGRATIONS_DIRECTORY))
    finally:
        _dispose(migration)
    runtime = create_app(_runtime_config(path), start_worker=False)
    try:
        with runtime.app_context():
            legacy_band_id = db.session.execute(text(
                'SELECT id FROM band WHERE is_legacy_import = 1'
            )).scalar_one()
            song = Song(title='song', artist='artist')
            rehearsal = Rehearsal(title='rehearsal', date=date(2026, 1, 1))
            assert rehearsal.band_id is None and rehearsal.visibility is None
            assert rehearsal.created_by_membership_id is None
            rehearsal.songs.append(song)
            db.session.add(rehearsal)
            db.session.commit()
            rehearsal_id, song_id = rehearsal.id, song.id
            db.session.remove()
            persisted = db.session.get(Rehearsal, rehearsal_id)
            assert persisted.band_id == legacy_band_id
            assert persisted.visibility == 'PUBLIC'
            assert persisted.rehearsal_type == 'UNCLASSIFIED'
            assert persisted.created_by_membership_id is None
            assert [(item.id, item.band_id, item.visibility) for item in persisted.songs] == [
                (song_id, legacy_band_id, 'PUBLIC')]
            assert db.session.execute(text(
                'SELECT r.band_id, r.visibility, rs.song_id, s.band_id FROM rehearsal r '
                'JOIN rehearsal_songs rs ON rs.rehearsal_id=r.id JOIN song s ON s.id=rs.song_id '
                'WHERE r.id=:id'
            ), {'id': rehearsal_id}).one() == (legacy_band_id, 'PUBLIC', song_id, legacy_band_id)
    finally:
        _dispose(runtime)


def test_validated_backfill_assigns_legacy_scope_for_v1_writer_families(tmp_path):
    runtime = _backfilled_runtime(tmp_path / 'writer-families.db')
    try:
        response = runtime.test_client().get('/rehearsals')
        assert response.status_code == 503
        assert response.get_json()['error'] == 'tenant_schema_unavailable'
        with runtime.app_context():
            legacy_band_id = db.session.execute(text(
                'SELECT id FROM band WHERE is_legacy_import = 1'
            )).scalar_one()

            song_id, song_band_id = _insert_legacy_song_core()
            member_id = _insert_legacy_member_core()
            rehearsal_id = _insert_legacy_rehearsal_core(song_id)
            db.session.commit()

            media = Media(song_id=song_id, rehearsal_id=rehearsal_id, filename='clip.mp4', file_type='video')
            log = PersonalLog(member_id=member_id, title='log', filename='log.mp4', file_type='video')
            gallery = GalleryImage(filename='gallery.png')
            announcement = Announcement(content='notice')
            suggestion = SongSuggestion(title='suggestion', artist='artist', link='https://example.test')
            db.session.add_all((media, log, gallery, announcement, suggestion))
            db.session.commit()

            root = Comment(media_id=media.id, author='author', content='root')
            root.set_password('password')
            db.session.add(root)
            db.session.commit()
            reply = Comment(parent_id=root.id, author='author', content='reply')
            reply.set_password('password')
            song_vote = SongVote(song_id=song_id, voter_hash='song-voter', value=1)
            media_vote = MediaVote(media_id=media.id, voter_hash='media-voter', value=1)
            media_session = MultipartUploadSession(
                r2_upload_id='media-upload', object_key='media/clip.mp4', original_filename='clip.mp4',
                content_type='video/mp4', declared_bytes=1, song_id=song_id,
            )
            log_session = PersonalLogMultipartUploadSession(
                r2_upload_id='log-upload', object_key='personal_logs/log.mp4', original_filename='log.mp4',
                title='log', content_type='video/mp4', declared_bytes=1, member_id=member_id,
            )
            db.session.add_all((reply, song_vote, media_vote, media_session, log_session))
            db.session.commit()

            # This path is also used by direct-upload completion and the
            # background worker enqueue, rather than only by route constructors.
            background_media = create_media(song_id=song_id, filename='worker.mp4', file_type='video')
            save_media_and_start(runtime, background_media)

            scoped = (media, log, gallery, announcement, suggestion,
                      root, reply, song_vote, media_vote, media_session, log_session, background_media)
            assert all(item.band_id == legacy_band_id for item in scoped)
            assert db.session.execute(text('SELECT band_id FROM member WHERE id=:id'),
                                      {'id': member_id}).scalar_one() == legacy_band_id
            assert db.session.execute(text('SELECT band_id, visibility FROM rehearsal WHERE id=:id'),
                                      {'id': rehearsal_id}).one() == (legacy_band_id, 'PUBLIC')
            assert db.session.execute(text('SELECT band_id, visibility FROM song WHERE id=:id'),
                                      {'id': song_id}).one() == (song_band_id, 'PUBLIC')
            visible = (media, log, gallery, announcement, suggestion, background_media)
            assert all(item.visibility == 'PUBLIC' for item in visible)
            assert db.session.execute(text('SELECT count(*) FROM rehearsal_songs')).scalar_one() == 1
    finally:
        _dispose(runtime)


@pytest.mark.parametrize(
    ('label', 'statement', 'expected'),
    [
        ('media/song', 'UPDATE media SET band_id = :other WHERE id = :id', 'media/song'),
        ('log/member', 'UPDATE personal_log SET band_id = :other WHERE id = :id', 'personal_log/member'),
        ('rehearsal/song', 'UPDATE rehearsal SET band_id = :other WHERE id = :id', 'rehearsal/song'),
        ('song vote', 'UPDATE song_vote SET band_id = :other WHERE id = :id', 'song_vote/song'),
        ('media vote', 'UPDATE media_vote SET band_id = :other WHERE id = :id', 'media_vote/media'),
        ('upload target', 'UPDATE multipart_upload_session SET band_id = :other WHERE id = :id', 'session/song'),
        ('upload rehearsal', 'UPDATE multipart_upload_session SET band_id = :other WHERE id = :id', 'session/rehearsal'),
    ],
)
def test_relationship_validator_rejects_cross_band_targets(tmp_path, label, statement, expected):
    runtime = _backfilled_runtime(tmp_path / f"{label.replace('/', '-')}.db")
    try:
        with runtime.app_context():
            song_id, song_band_id = _insert_legacy_song_core()
            member_id = _insert_legacy_member_core()
            rehearsal_id = _insert_legacy_rehearsal_core(song_id)
            media = Media(song_id=song_id, rehearsal_id=rehearsal_id, filename='clip.mp4')
            log = PersonalLog(member_id=member_id, title='log', filename='log.mp4', file_type='video')
            db.session.add_all((media, log))
            db.session.commit()
            vote = SongVote(song_id=song_id, voter_hash='song-voter', value=1)
            media_vote = MediaVote(media_id=media.id, voter_hash='media-voter', value=1)
            session = MultipartUploadSession(
                r2_upload_id='upload', object_key='media/clip.mp4', original_filename='clip.mp4',
                content_type='video/mp4', declared_bytes=1, song_id=song_id, rehearsal_id=rehearsal_id,
            )
            db.session.add_all((vote, media_vote, session))
            db.session.commit()
            other_id = _insert_other_band(f'other-{label}')
            db.session.commit()
            target_id = {
                'media/song': media.id, 'log/member': log.id, 'rehearsal/song': rehearsal_id,
                'song vote': vote.id, 'media vote': media_vote.id, 'upload target': session.id,
                'upload rehearsal': session.id,
            }[label]
            db.session.execute(text(statement), {'other': other_id, 'id': target_id})
            db.session.commit()
            defects, _ = _validate_relationships(db.session.connection(), song_band_id)
            assert any(item['relationship'] == expected for item in defects)
    finally:
        _dispose(runtime)


def test_relationship_validator_rejects_comment_scope_and_cross_band_creator(tmp_path):
    runtime = _backfilled_runtime(tmp_path / 'comment-and-creator.db')
    try:
        with runtime.app_context():
            song_id, song_band_id = _insert_legacy_song_core()
            media = Media(song_id=song_id, filename='clip.mp4')
            db.session.add(media)
            db.session.commit()
            comment = Comment(media_id=media.id, author='author', content='root')
            comment.set_password('password')
            db.session.add(comment)
            user = AppUser(supabase_user_id='other-user', email='other@example.test')
            other_id = _insert_other_band('other-creator')
            db.session.add(user)
            db.session.commit()
            # This fixture deliberately stops at historical revision 05. The
            # current ORM includes later columns, so insert only the columns
            # that existed in that frozen schema instead of issuing an ORM
            # insert against a table that predates join_introduction.
            membership_id = db.session.execute(text(
                'INSERT INTO band_membership '
                '(band_id, user_id, role, status, requested_at, approved_at, left_at, acted_by_user_id) '
                'VALUES (:band_id, :user_id, :role, :status, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL, NULL) '
                'RETURNING id'
            ), {'band_id': other_id, 'user_id': user.id, 'role': 'owner', 'status': 'active'}).scalar_one()
            db.session.commit()
            db.session.execute(text('UPDATE comment SET band_id=:other WHERE id=:id'),
                               {'other': other_id, 'id': comment.id})
            db.session.execute(text('UPDATE song SET created_by_membership_id=:membership WHERE id=:id'),
                               {'membership': membership_id, 'id': song_id})
            db.session.commit()
            with pytest.raises(TenantBackfillError, match='crosses tenant scope'):
                _validate_relationships(db.session.connection(), song_band_id)
            db.session.execute(text('UPDATE comment SET band_id=:band WHERE id=:id'),
                               {'band': song_band_id, 'id': comment.id})
            db.session.commit()
            defects, _ = _validate_relationships(db.session.connection(), song_band_id)
            assert any(item['relationship'] == 'song/creator_membership' for item in defects)
    finally:
        _dispose(runtime)
