"""Persist and authorize themes independently of the other band settings."""

import pytest

from band_service import BAND_THEMES, band_dict, update_band_theme
from errors import ValidationError
from extensions import db
from models import AppUser, AuditEvent, Band
from tests.test_band_profile import access_app, profile_client, signer  # noqa: F401


def test_theme_owner_update_and_public_read_are_scoped_to_the_band(profile_client):
    client = profile_client['client']
    band_id = profile_client['bands']['band-b']
    other_id = profile_client['bands']['band-a']
    owner = profile_client['principals']['owner_b']
    by_slug = '/api/v2/bands/by-slug/band-b'
    endpoint = f'/api/v2/bands/{band_id}/theme'
    public = client.get(by_slug).get_json()['band']
    assert public['theme'] == 'signal'
    assert public['permissions']['can_edit_band_theme'] is False
    owner_view = client.get(by_slug, headers=owner).get_json()['band']
    assert owner_view['permissions']['can_edit_band_theme'] is True
    for theme in sorted(BAND_THEMES - {'velvet'}) + ['velvet']:
        response = client.patch(endpoint, headers=owner, json={'theme': theme})
        assert response.status_code == 200
        assert response.get_json()['band']['theme'] == theme
    assert client.patch(endpoint, headers=owner, json={'theme': 'velvet'}).status_code == 200
    assert client.get(by_slug).get_json()['band']['theme'] == 'velvet'
    assert client.get(f'{by_slug}/introduction').get_json()['introduction']['band']['theme'] == 'velvet'
    with profile_client['app'].app_context():
        assert db.session.get(Band, band_id).theme == 'velvet'
        assert db.session.get(Band, other_id).theme == 'signal'
        audits = AuditEvent.query.filter_by(event_type='band_theme_updated').all()
        assert len(audits) == len(BAND_THEMES)
        assert all(event.band_id == band_id for event in audits)


def test_theme_write_rejects_nonowners_and_invalid_payloads(profile_client):
    client = profile_client['client']
    endpoint = f"/api/v2/bands/{profile_client['bands']['band-a']}/theme"
    principals = profile_client['principals']
    assert client.patch(endpoint, json={'theme': 'night'}).status_code == 401
    for principal in ('admin_a', 'member_a', 'pending', 'rejected', 'left', 'owner_b'):
        response = client.patch(endpoint, headers=principals[principal], json={'theme': 'night'})
        assert response.status_code == (403 if principal in {'admin_a', 'member_a'} else 404)
    assert client.patch('/api/v2/bands/999999/theme', headers=principals['owner_a'],
                        json={'theme': 'night'}).status_code == 404
    for payload in ({}, {'theme': 'unknown'}, {'theme': ['signal']}, {'theme': None},
                    {'theme': 'night', 'description': 'bad'}, {'theme': ' Signal '}):
        assert client.patch(endpoint, headers=principals['owner_a'], json=payload).status_code == 400
    with profile_client['app'].app_context():
        assert Band.query.filter_by(slug='band-a').one().theme == 'signal'
        assert AuditEvent.query.filter_by(event_type='band_theme_updated').count() == 0


def test_verified_nonmember_platform_admin_can_manage_only_the_private_band_theme(profile_client):
    app, client = profile_client['app'], profile_client['client']
    band_id = profile_client['bands']['band-a']
    owner = profile_client['principals']['owner_b']
    by_slug = '/api/v2/bands/by-slug/band-a'
    management = f'{by_slug}/theme-management'
    assert client.get(management).status_code == 404
    assert client.get(management, headers=owner).status_code == 404

    with app.app_context():
        actor = AppUser.query.filter_by(email='outsider@example.com').one()
        actor.is_platform_admin = True
        actor.email_verified = False
        db.session.commit()
        band = db.session.get(Band, band_id)
        assert band_dict(band, actor)['permissions']['can_edit_band_theme'] is False
        with pytest.raises(ValidationError, match='Active verified account'):
            update_band_theme(actor, band_id, {'theme': 'grid'})
        actor.email_verified = True
        actor.status = 'disabled'
        db.session.commit()
        with pytest.raises(ValidationError, match='Active verified account'):
            update_band_theme(actor, band_id, {'theme': 'grid'})
        actor.status = 'active'
        db.session.commit()

    assert client.get(by_slug, headers=owner).status_code == 404
    assert client.get(f'{by_slug}/introduction', headers=owner).status_code == 404
    response = client.get(management, headers=owner)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'private, no-store'
    assert response.get_json()['band'] == {
        'id': band_id, 'slug': 'band-a', 'name': 'Band A', 'theme': 'signal',
        'permissions': {'can_edit_band_theme': True},
    }
    response = client.patch(f'/api/v2/bands/{band_id}/theme', headers=owner, json={'theme': 'grid'})
    assert response.status_code == 200
    assert response.get_json()['band'] == client.get(management, headers=owner).get_json()['band']
    assert response.get_json()['band']['theme'] == 'grid'
    assert client.patch(f'/api/v2/bands/{band_id}/profile', headers=owner,
                        json={'description': 'not allowed'}).status_code == 404
