
from datetime import datetime, timedelta, timezone
import uuid
from sqlalchemy import ForeignKeyConstraint, event, select, text
from werkzeug.security import generate_password_hash, check_password_hash
from extensions import db


class AppUser(db.Model):
    """Local authorization profile for a Supabase-authenticated person.

    Passwords and refresh tokens are intentionally never stored here.
    """
    __tablename__ = 'app_user'

    id = db.Column(db.Integer, primary_key=True)
    supabase_user_id = db.Column(db.String(64), nullable=False, unique=True)
    email = db.Column(db.String(320), nullable=False, unique=True)
    display_name = db.Column(db.String(100), nullable=True)
    status = db.Column(db.String(20), nullable=False, default='active', server_default='active')
    email_verified = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    is_platform_admin = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc), nullable=False)

    def to_dict(self):
        return {
            'id': self.supabase_user_id,
            'email': self.email,
            'display_name': self.display_name,
            'status': self.status,
            'email_verified': self.email_verified,
            'is_platform_admin': self.is_platform_admin,
        }


class AuthBootstrapState(db.Model):
    """One-row claim guard for the initial platform administrator."""
    __tablename__ = 'auth_bootstrap_state'

    key = db.Column(db.String(64), primary_key=True)
    claimed_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=False, unique=True)
    claimed_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)


class PolicyAcceptanceReceipt(db.Model):
    """Server-owned receipt for the minimum new-account policy assertions."""
    __tablename__ = 'policy_acceptance_receipt'

    user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='CASCADE'),
                        primary_key=True, autoincrement=False)
    terms_version = db.Column(db.String(100), nullable=False)
    privacy_version = db.Column(db.String(100), nullable=False)
    terms_accepted = db.Column(db.Boolean, nullable=False)
    age_14_plus = db.Column(db.Boolean, nullable=False)
    accepted_at = db.Column(db.DateTime(timezone=True), nullable=False)

    user = db.relationship('AppUser', backref=db.backref('policy_acceptance_receipt', uselist=False))

    __table_args__ = (
        db.CheckConstraint("terms_version <> ''", name='ck_policy_receipt_terms_version'),
        db.CheckConstraint("privacy_version <> ''", name='ck_policy_receipt_privacy_version'),
        db.CheckConstraint('terms_accepted IS TRUE', name='ck_policy_receipt_terms_accepted'),
        db.CheckConstraint('age_14_plus IS TRUE', name='ck_policy_receipt_age_assertion'),
    )


# Phase 3 tables are intentionally not part of ``baseline_metadata()``.  They
# are created only by Alembic revision 20260915_03, never by the v1
# compatibility ``create_all`` startup path.
class Band(db.Model):
    __tablename__ = 'band'

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    slug = db.Column(db.String(80), nullable=False, unique=True)
    description = db.Column(db.Text, nullable=True)
    theme = db.Column(db.String(16), nullable=False, default='signal', server_default='signal')
    default_visibility = db.Column(db.String(20), nullable=False,
                                   default='PUBLIC', server_default='PUBLIC')
    member_roster_public = db.Column(db.Boolean, nullable=False, default=True, server_default='1')
    storage_quota_bytes = db.Column(db.BigInteger, nullable=False,
                                    default=20 * 1024 * 1024 * 1024,
                                    server_default=str(20 * 1024 * 1024 * 1024))
    # NULL is reserved for an ownerless legacy import band until the one-time
    # ownership-claim workflow assigns its first owner. New creation requests
    # continue to require a real requester at service level.
    created_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True)
    is_legacy_import = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc), nullable=False)
    deleted_at = db.Column(db.DateTime, nullable=True)
    purge_after = db.Column(db.DateTime, nullable=True)

    memberships = db.relationship('BandMembership', backref='band', lazy=True,
                                  cascade='all, delete-orphan')

    __table_args__ = (
        db.CheckConstraint("default_visibility IN ('PUBLIC', 'MEMBERS')", name='ck_band_visibility'),
        db.CheckConstraint('storage_quota_bytes > 0', name='ck_band_storage_quota'),
    )


class BandMembership(db.Model):
    __tablename__ = 'band_membership'

    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='CASCADE'), nullable=False, index=True)
    user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='CASCADE'), nullable=False, index=True)
    role = db.Column(db.String(20), nullable=False, default='member', server_default='member')
    status = db.Column(db.String(20), nullable=False, default='pending', server_default='pending')
    requested_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    approved_at = db.Column(db.DateTime, nullable=True)
    left_at = db.Column(db.DateTime, nullable=True)
    acted_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True)
    join_introduction = db.Column(db.String(300), nullable=True)
    requested_name = db.Column(db.String(100), nullable=True)
    requested_positions_json = db.Column(db.Text, nullable=True)
    requested_custom_position = db.Column(db.String(50), nullable=True)

    user = db.relationship('AppUser', foreign_keys=[user_id])
    acted_by = db.relationship('AppUser', foreign_keys=[acted_by_user_id])

    __table_args__ = (
        db.UniqueConstraint('band_id', 'user_id', name='uq_band_membership_user'),
        # A partial unique index is portable between SQLite and PostgreSQL and
        # gives the owner invariant a database backstop: a band can never have
        # two active owners, including when two application processes race.
        db.Index(
            'uq_band_membership_active_owner', 'band_id', unique=True,
            sqlite_where=db.text("role = 'owner' AND status = 'active'"),
            postgresql_where=db.text("role = 'owner' AND status = 'active'"),
        ),
        db.CheckConstraint("role IN ('owner', 'admin', 'member')", name='ck_band_membership_role'),
        db.CheckConstraint("status IN ('pending', 'active', 'rejected', 'left')", name='ck_band_membership_status'),
    )


class BandAvailabilityState(db.Model):
    __tablename__ = 'band_availability_state'
    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='CASCADE'), primary_key=True,
                        autoincrement=False)
    generation = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    last_reset_at = db.Column(db.DateTime(timezone=True), nullable=True)
    last_reset_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True)
    __table_args__ = (db.CheckConstraint('generation >= 0', name='ck_availability_state_generation'),)


class BandAvailabilityDay(db.Model):
    __tablename__ = 'band_availability_day'
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='CASCADE'), nullable=False)
    membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id', ondelete='CASCADE'), nullable=False)
    date = db.Column(db.Date, nullable=False)
    morning = db.Column(db.String(20), nullable=False, default='UNKNOWN', server_default='UNKNOWN')
    afternoon = db.Column(db.String(20), nullable=False, default='UNKNOWN', server_default='UNKNOWN')
    evening = db.Column(db.String(20), nullable=False, default='UNKNOWN', server_default='UNKNOWN')
    revision = db.Column(db.Integer, nullable=False, default=1, server_default='1')
    __table_args__ = (
        db.UniqueConstraint('band_id', 'membership_id', 'date', name='uq_availability_day_member_date'),
        db.Index('ix_availability_day_band_date_member', 'band_id', 'date', 'membership_id'),
        db.CheckConstraint('revision > 0', name='ck_availability_day_revision'),
        *(db.CheckConstraint(f"{period} IN ('AVAILABLE', 'UNAVAILABLE', 'UNKNOWN')",
                             name=f'ck_availability_day_{period}') for period in ('morning', 'afternoon', 'evening')),
    )


class BandPersonalScheduleNote(db.Model):
    __tablename__ = 'band_personal_schedule_note'
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='CASCADE'), nullable=False)
    membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id', ondelete='CASCADE'), nullable=False)
    date = db.Column(db.Date, nullable=False)
    period = db.Column(db.String(20), nullable=False)
    # NULL is a deletion tombstone: old clients cannot recreate a deleted note.
    body = db.Column(db.String(200), nullable=True)
    visibility = db.Column(db.String(20), nullable=False, default='PRIVATE', server_default='PRIVATE')
    revision = db.Column(db.Integer, nullable=False, default=1, server_default='1')
    __table_args__ = (
        db.UniqueConstraint('band_id', 'membership_id', 'date', 'period', name='uq_schedule_note_member_date_period'),
        db.Index('ix_schedule_note_band_date_member', 'band_id', 'date', 'membership_id'),
        db.CheckConstraint('revision > 0', name='ck_schedule_note_revision'),
        db.CheckConstraint("period IN ('morning', 'afternoon', 'evening')", name='ck_schedule_note_period'),
        db.CheckConstraint("visibility IN ('PRIVATE', 'BAND')", name='ck_schedule_note_visibility'),
    )


class BandCreationRequest(db.Model):
    __tablename__ = 'band_creation_request'

    id = db.Column(db.Integer, primary_key=True)
    requested_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='CASCADE'), nullable=False,
                                      index=True)
    name = db.Column(db.String(120), nullable=False)
    slug = db.Column(db.String(80), nullable=False)
    description = db.Column(db.Text, nullable=True)
    status = db.Column(db.String(20), nullable=False, default='pending', server_default='pending')
    reviewed_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True)
    review_note = db.Column(db.Text, nullable=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=True, unique=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    reviewed_at = db.Column(db.DateTime, nullable=True)

    requested_by = db.relationship('AppUser', foreign_keys=[requested_by_user_id])
    reviewed_by = db.relationship('AppUser', foreign_keys=[reviewed_by_user_id])
    band = db.relationship('Band')

    __table_args__ = (
        # Only one still-actionable request for a user/slug can exist.  Old
        # decisions remain as history and do not prevent a later request.
        db.Index(
            'uq_band_creation_request_pending_user_slug', 'requested_by_user_id', 'slug', unique=True,
            sqlite_where=db.text("status = 'pending'"),
            postgresql_where=db.text("status = 'pending'"),
        ),
        db.CheckConstraint("status IN ('pending', 'active', 'rejected')", name='ck_band_creation_request_status'),
    )


class BandRequestEmailOutbox(db.Model):
    """Durable, non-content-bearing record of a request decision notification.

    This table is intentionally only the persistence foundation. Delivery is
    performed by an explicitly enabled worker in a later implementation.
    """
    __tablename__ = 'band_request_email_outbox'

    id = db.Column(db.Integer, primary_key=True)
    request_id = db.Column(
        db.Integer, db.ForeignKey('band_creation_request.id', ondelete='SET NULL'),
        nullable=True,
    )


    recipient_user_id = db.Column(
        db.Integer, db.ForeignKey('app_user.id', ondelete='SET NULL'), nullable=True,
    )
    decision = db.Column(db.String(20), nullable=False)
    status = db.Column(db.String(20), nullable=False, default='pending', server_default='pending')
    attempt_count = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    manual_retry_count = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    next_attempt_at = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    lease_until = db.Column(db.DateTime(timezone=True), nullable=True)
    lease_token = db.Column(db.String(64), nullable=True)
    sent_at = db.Column(db.DateTime(timezone=True), nullable=True)
    last_error_code = db.Column(
        db.String(50), nullable=False, default='none', server_default='none',
    )
    created_at = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc),
    )

    __table_args__ = (
        db.CheckConstraint("decision IN ('approved', 'rejected')", name='ck_band_request_email_decision'),
        db.CheckConstraint(
            "status IN ('pending', 'leased', 'sent', 'failed', 'suppressed')",
            name='ck_band_request_email_status',
        ),
        db.CheckConstraint('attempt_count > -1', name='ck_band_request_email_attempt_count'),
        db.CheckConstraint('manual_retry_count > -1', name='ck_band_request_email_manual_retry_count'),
        db.CheckConstraint(
            "last_error_code IN ('none', 'smtp_unavailable', 'smtp_timeout', 'smtp_rejected', "
            "'recipient_unavailable', 'invalid_configuration', 'unknown')",
            name='ck_band_request_email_error_code',
        ),
        db.UniqueConstraint('request_id', name='uq_band_request_email_request'),
        db.Index('ix_band_request_email_due', 'status', 'next_attempt_at', 'id'),
        db.Index('ix_band_request_email_lease', 'status', 'lease_until', 'id'),
    )


class R2DeletionTask(db.Model):
    """Private, durable state for one user-requested file deletion."""
    __tablename__ = 'r2_deletion_task'

    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    resource_type = db.Column(db.String(32), nullable=False)
    resource_id = db.Column(db.Integer, nullable=False)
    status = db.Column(db.String(20), nullable=False, default='queued', server_default='queued')
    # Contains only server-resolved, validated keys while incomplete. The
    # final DB transaction nulls it together with deleting the target row.
    object_keys = db.Column(db.JSON(none_as_null=True), nullable=True)
    attempt_count = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    available_at = db.Column(db.DateTime(timezone=True), nullable=False,
                             default=lambda: datetime.now(timezone.utc))
    lease_token = db.Column(db.String(64), nullable=True)
    lease_expires_at = db.Column(db.DateTime(timezone=True), nullable=True)
    error_code = db.Column(db.String(40), nullable=False, default='none', server_default='none')
    actor_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='SET NULL'), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False,
                           default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False,
                           default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc))
    completed_at = db.Column(db.DateTime(timezone=True), nullable=True)

    __table_args__ = (
        db.UniqueConstraint('band_id', 'resource_type', 'resource_id',
                            name='uq_r2_deletion_task_target'),
        db.CheckConstraint("resource_type IN ('media', 'personal_log', 'gallery')",
                           name='ck_r2_deletion_task_resource_type'),
        db.CheckConstraint("status IN ('queued', 'processing', 'retry_wait', 'blocked', 'completed')",
                           name='ck_r2_deletion_task_status'),
        db.CheckConstraint('attempt_count >= 0', name='ck_r2_deletion_task_attempt_count'),
        db.CheckConstraint('resource_id > 0', name='ck_r2_deletion_task_resource_id'),
        db.CheckConstraint("error_code IN ('none', 'storage_unavailable', 'key_conflict', 'invalid_key', 'unknown')",
                           name='ck_r2_deletion_task_error_code'),
        db.CheckConstraint(
            "(status = 'completed' AND object_keys IS NULL) OR "
            "(status != 'completed' AND object_keys IS NOT NULL)",
            name='ck_r2_deletion_task_manifest_state',
        ),
        db.CheckConstraint(
            "(status = 'processing' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL) OR "
            "(status != 'processing' AND lease_token IS NULL AND lease_expires_at IS NULL)",
            name='ck_r2_deletion_task_lease_state',
        ),
        db.Index('ix_r2_deletion_task_due', 'status', 'available_at', 'created_at'),
        db.Index('ix_r2_deletion_task_lease', 'status', 'lease_expires_at'),
    )


class BandInviteCode(db.Model):
    __tablename__ = 'band_invite_code'

    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='CASCADE'), nullable=False, index=True)
    token_hash = db.Column(db.String(64), nullable=False, unique=True)
    created_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    revoked_at = db.Column(db.DateTime, nullable=True)
    revoked_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True)

    band = db.relationship('Band')
    created_by = db.relationship('AppUser', foreign_keys=[created_by_user_id])
    revoked_by = db.relationship('AppUser', foreign_keys=[revoked_by_user_id])


class BandInviteLink(db.Model):
    """Reusable, 24-hour invitation capability; only its digest is retained."""
    __tablename__ = 'band_invite_link'

    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='CASCADE'), nullable=False, index=True)
    token_hash = db.Column(db.String(64), nullable=False, unique=True)
    created_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    revoked_at = db.Column(db.DateTime(timezone=True), nullable=True)
    revoked_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True)
    __table_args__ = (
        db.CheckConstraint('expires_at > created_at', name='ck_band_invite_link_expiry'),
        db.Index('ix_band_invite_link_band_created', 'band_id', 'created_at', 'id'),
    )


class InviteResumeContext(db.Model):
    """Short-lived email-bound return context; never stores raw token or email."""
    __tablename__ = 'invite_resume_context'

    id = db.Column(db.Integer, primary_key=True)
    invite_link_id = db.Column(db.Integer, db.ForeignKey('band_invite_link.id', ondelete='CASCADE'),
                               nullable=False, index=True)
    context_hash = db.Column(db.String(64), nullable=False, unique=True)
    expected_email_hmac = db.Column(db.String(64), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    claimed_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='CASCADE'), nullable=True)
    claimed_at = db.Column(db.DateTime(timezone=True), nullable=True)
    completed_at = db.Column(db.DateTime(timezone=True), nullable=True)
    __table_args__ = (
        db.CheckConstraint('expires_at > created_at', name='ck_invite_resume_context_expiry'),
        db.CheckConstraint('(claimed_user_id IS NULL) = (claimed_at IS NULL)',
                           name='ck_invite_resume_context_claim_state'),
        db.Index('ix_invite_resume_context_link_live', 'invite_link_id', 'expires_at', 'completed_at'),
    )


class LegacyBandClaimToken(db.Model):
    """One-time capability for assigning the first owner of a legacy band.

    The raw 256-bit token never reaches this model: only its SHA-256 digest is
    persisted.  The partial unique index permits history while allowing one
    outstanding capability for the one supported purpose on each legacy band.
    """
    __tablename__ = 'legacy_band_claim_token'

    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='CASCADE'), nullable=False, index=True)
    purpose = db.Column(db.String(40), nullable=False, default='initial_owner', server_default='initial_owner')
    token_hash = db.Column(db.String(64), nullable=False, unique=True)
    issued_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    expires_at = db.Column(db.DateTime, nullable=False)
    invalidated_at = db.Column(db.DateTime, nullable=True)
    invalidated_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True)
    redeemed_at = db.Column(db.DateTime, nullable=True)
    redeemed_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True)

    band = db.relationship('Band')
    issued_by = db.relationship('AppUser', foreign_keys=[issued_by_user_id])
    invalidated_by = db.relationship('AppUser', foreign_keys=[invalidated_by_user_id])
    redeemed_by = db.relationship('AppUser', foreign_keys=[redeemed_by_user_id])

    __table_args__ = (
        db.Index(
            'uq_legacy_band_claim_outstanding', 'band_id', 'purpose', unique=True,
            sqlite_where=db.text('invalidated_at IS NULL AND redeemed_at IS NULL'),
            postgresql_where=db.text('invalidated_at IS NULL AND redeemed_at IS NULL'),
        ),
        db.CheckConstraint("purpose = 'initial_owner'", name='ck_legacy_band_claim_purpose'),
    )


class AuditEvent(db.Model):
    __tablename__ = 'audit_event'

    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='SET NULL'), nullable=True, index=True)
    actor_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='SET NULL'), nullable=True, index=True)
    event_type = db.Column(db.String(100), nullable=False)
    target_type = db.Column(db.String(100), nullable=True)
    target_id = db.Column(db.String(100), nullable=True)
    details_json = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)

    band = db.relationship('Band')
    actor = db.relationship('AppUser')
    __table_args__ = (
        db.Index('ix_audit_event_upload_policy_target', 'target_type', 'target_id',
                 sqlite_where=db.text("event_type = 'upload_policy_confirmed'"),
                 postgresql_where=db.text("event_type = 'upload_policy_confirmed'")),
    )


class ContentRestriction(db.Model):
    """An operator-reviewed case restricts access without deleting content."""
    __tablename__ = 'content_restriction'

    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False)
    resource_type = db.Column(db.String(20), nullable=False)
    resource_id = db.Column(db.Integer, nullable=False)
    case_ref = db.Column(db.String(36), nullable=False)
    reason_code = db.Column(db.String(20), nullable=False)
    state = db.Column(db.String(10), nullable=False, default='active', server_default='active')
    created_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='SET NULL'), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False,
                           default=lambda: datetime.now(timezone.utc))
    released_by_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='SET NULL'), nullable=True)
    released_at = db.Column(db.DateTime(timezone=True), nullable=True)

    __table_args__ = (
        db.UniqueConstraint('band_id', 'resource_type', 'resource_id', 'case_ref',
                            name='uq_content_restriction_case_target'),
        db.CheckConstraint('resource_id > 0', name='ck_content_restriction_resource_id'),
        db.CheckConstraint("resource_type IN ('song','rehearsal','member','media','personal_log',"
                           "'gallery','announcement','suggestion','comment')",
                           name='ck_content_restriction_resource_type'),
        db.CheckConstraint("reason_code IN ('copyright','privacy','portrait','other_rights')",
                           name='ck_content_restriction_reason'),
        db.CheckConstraint("state IN ('active','released')", name='ck_content_restriction_state'),
        db.CheckConstraint("(state = 'active' AND released_at IS NULL AND released_by_user_id IS NULL) OR "
                           "(state = 'released' AND released_at IS NOT NULL)",
                           name='ck_content_restriction_release'),
        db.Index('ix_content_restriction_active_target', 'band_id', 'resource_type', 'resource_id',
                 sqlite_where=db.text("state = 'active'"),
                 postgresql_where=db.text("state = 'active'")),
    )


class TenantBackfillState(db.Model):
    """Explicit operator evidence for the expand -> backfill -> contract path."""
    __tablename__ = 'tenant_backfill_state'

    key = db.Column(db.String(80), primary_key=True)
    status = db.Column(db.String(20), nullable=False)
    report_json = db.Column(db.Text, nullable=True)
    validated_at = db.Column(db.DateTime, nullable=True)
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        db.CheckConstraint("status IN ('planned', 'applying', 'validated', 'failed')",
                           name='ck_tenant_backfill_state_status'),
    )


@event.listens_for(AuditEvent, 'before_update')
@event.listens_for(AuditEvent, 'before_delete')
def _audit_events_are_append_only(mapper, connection, target):
    """Keep audit history immutable even when code uses an ORM session."""
    raise RuntimeError('Audit events are append-only and cannot be changed or deleted.')


class Song(db.Model):
    public_override = db.Column(db.Boolean, nullable=False, default=False, server_default=db.false())
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    visibility = db.Column(db.String(20), nullable=False, default='PUBLIC', server_default='PUBLIC')
    title = db.Column(db.String(100), nullable=False)
    artist = db.Column(db.String(100), nullable=False)
    status = db.Column(db.String(20), default='Practice')  # Practice, Completed, OnHold
    chords = db.Column(db.Text, nullable=True)
    link = db.Column(db.String(200), nullable=True)
    memo = db.Column(db.Text, nullable=True)
    genre = db.Column(db.String(50), nullable=True)
    difficulty = db.Column(db.Integer, default=3)
    sheet_music = db.Column(db.String(200), nullable=True)
    sheet_music_object_key = db.Column(db.String(500), nullable=True)
    upvote_count = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    downvote_count = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    vote_score = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc))

    votes = db.relationship('SongVote', backref='song', lazy=True,
                            cascade='all, delete-orphan')
    __table_args__ = (
        db.CheckConstraint("visibility IN ('PUBLIC', 'MEMBERS')", name='ck_song_visibility'),
        db.Index('ix_song_band_visibility_id', 'band_id', 'visibility', 'id'),
    )

    def to_dict(self, media_viewer_votes=None, *, media_items=None, rehearsal_items=None):
        from content_restrictions import is_restricted, require_unrestricted
        require_unrestricted(self)
        media_viewer_votes = media_viewer_votes or {}
        # Keep the pre-vote list order for Song itself.  Votes only rank media
        # within a song; ties retain the historical ID/insertion order.
        media_source = self.media_files if media_items is None else media_items
        rehearsal_source = self.rehearsals if rehearsal_items is None else rehearsal_items
        media = sorted(
            (item for item in media_source if item.band_id == self.band_id and not is_restricted(item)),
            key=lambda item: (-item.vote_score, item.id),
        )
        rehearsals = [item for item in rehearsal_source if item.band_id == self.band_id and not is_restricted(item)]
        return {
            'id': self.id,
            'title': self.title,
            'artist': self.artist,
            'status': self.status,
            'chords': self.chords,
            'link': self.link,
            'memo': self.memo,
            'genre': self.genre,
            'difficulty': self.difficulty,
            'sheet_music': self.sheet_music,
            'has_featured_media': any(m.is_featured for m in media),
            'media': [item.to_dict(viewer_vote=media_viewer_votes.get(item.id, 0)) for item in media],
            'rehearsals': [{'id': r.id, 'title': r.title, 'date': r.date.isoformat()} for r in rehearsals],
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
        }


class SongVote(db.Model):
    """One privacy-preserving vote per song and browser/device identity."""
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    is_legacy = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    song_id = db.Column(db.Integer, db.ForeignKey('song.id', ondelete='CASCADE'), nullable=False, index=True)
    voter_hash = db.Column(db.String(64), nullable=False)
    value = db.Column(db.Integer, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        db.UniqueConstraint('song_id', 'voter_hash', name='uq_song_vote_voter'),
        db.CheckConstraint('value IN (-1, 1)', name='ck_song_vote_value'),
    )


class Media(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    visibility = db.Column(db.String(20), nullable=False, default='PUBLIC', server_default='PUBLIC')
    song_id = db.Column(db.Integer, db.ForeignKey('song.id'), nullable=False)
    rehearsal_id = db.Column(db.Integer, db.ForeignKey('rehearsal.id'), nullable=True)
    filename = db.Column(db.String(200), nullable=False)
    # Canonical keys are additive: filename remains the v1 compatibility field.
    object_key = db.Column(db.String(500), nullable=True)
    original_filename = db.Column(db.String(200), nullable=True)
    file_type = db.Column(db.String(20), nullable=True)
    file_size = db.Column(db.Integer, nullable=True)
    # Video: queued -> processing -> completed/failed. Other media: not_required.
    transcoding_status = db.Column(db.String(20), default='not_required', nullable=False)
    audio_filename = db.Column(db.String(200), nullable=True)
    audio_object_key = db.Column(db.String(500), nullable=True)
    processing_error = db.Column(db.String(500), nullable=True)
    processing_started_at = db.Column(db.DateTime, nullable=True)
    processing_completed_at = db.Column(db.DateTime, nullable=True)
    processing_attempts = db.Column(db.Integer, default=0, nullable=False)
    processing_heartbeat_at = db.Column(db.DateTime, nullable=True)
    # Immutable 720p migration derivative.  ``filename`` remains the original
    # R2 key basename until an explicit, CAS-checked finalize references this.
    video_720_filename = db.Column(db.String(300), nullable=True)
    video_720_object_key = db.Column(db.String(500), nullable=True)
    video_720_source_etag = db.Column(db.String(200), nullable=True)
    video_720_profile = db.Column(db.String(100), nullable=True)
    video_720_completed_at = db.Column(db.DateTime, nullable=True)
    # Set only by the audited R2-prune command after the linked 720p video
    # and extracted M4A have both been verified.  ``filename`` remains the
    # historical original basename for auditability and record deletion.
    original_pruned_at = db.Column(db.DateTime, nullable=True)
    is_featured = db.Column(db.Boolean, default=False)
    upvote_count = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    downvote_count = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    vote_score = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))

    song = db.relationship('Song', backref=db.backref('media_files', lazy=True, cascade='all, delete-orphan'))
    rehearsal = db.relationship('Rehearsal', backref=db.backref('media_files', lazy=True))
    comments = db.relationship('Comment', backref='media', lazy=True, cascade='all, delete-orphan',
                               foreign_keys='Comment.media_id')
    votes = db.relationship('MediaVote', backref='media', lazy=True,
                            cascade='all, delete-orphan')
    __table_args__ = (
        db.CheckConstraint("visibility IN ('PUBLIC', 'MEMBERS')", name='ck_media_visibility'),
        db.Index('ix_media_band_song_visibility_score_id', 'band_id', 'song_id', 'visibility', 'vote_score', 'id'),
        db.Index('ix_media_band_rehearsal_visibility_score_id', 'band_id', 'rehearsal_id', 'visibility', 'vote_score', 'id'),
        db.Index('uq_media_featured_band_song', 'band_id', 'song_id', unique=True,
                 sqlite_where=db.text('is_featured IS TRUE'),
                 postgresql_where=db.text('is_featured IS TRUE')),
    )

    def to_dict(self, viewer_vote=0):
        from media_processing import processing_fields
        fields = processing_fields(self, 'media')
        qualities = {}
        if fields['original_url']:
            qualities['original'] = fields['original_url']
        if fields['video_720_url']:
            qualities['720p'] = fields['video_720_url']
        if fields['audio_url']:
            qualities['audio'] = fields['audio_url']
        
        return {
            'id': self.id,
            'song_id': self.song_id,
            'rehearsal_id': self.rehearsal_id,
            'rehearsal_title': self.rehearsal.title if self.rehearsal and self.rehearsal.band_id == self.band_id else None,
            'rehearsal_date': self.rehearsal.date.isoformat() if self.rehearsal and self.rehearsal.band_id == self.band_id and self.rehearsal.date else None,
            'song_title': self.song.title if self.song and self.song.band_id == self.band_id else None,
            'song_artist': self.song.artist if self.song and self.song.band_id == self.band_id else None,
            'filename': self.original_filename or self.filename,
            'file_type': self.file_type,
            'file_size': self.file_size,
            **fields,
            'qualities': qualities,
            'is_featured': self.is_featured,
            'upvote_count': self.upvote_count,
            'downvote_count': self.downvote_count,
            'vote_score': self.vote_score,
            'viewer_vote': viewer_vote,
            'comment_count': sum(comment.band_id == self.band_id for comment in self.comments),
            'created_at': self.created_at.isoformat() if self.created_at else None,
        }


class PublicArchiveLike(db.Model):
    """One public archive like per media item and account."""
    __tablename__ = 'public_archive_like'

    media_id = db.Column(db.Integer, db.ForeignKey('media.id', ondelete='CASCADE'),
                         primary_key=True, autoincrement=False)
    user_id = db.Column(db.Integer, db.ForeignKey('app_user.id', ondelete='CASCADE'),
                        primary_key=True, autoincrement=False, index=True)


class MediaVote(db.Model):
    """One privacy-preserving vote per media item and browser/device identity."""
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    is_legacy = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    media_id = db.Column(db.Integer, db.ForeignKey('media.id', ondelete='CASCADE'), nullable=False, index=True)
    voter_hash = db.Column(db.String(64), nullable=False)
    value = db.Column(db.Integer, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        db.UniqueConstraint('media_id', 'voter_hash', name='uq_media_vote_voter'),
        # Legacy device votes retain a NULL membership.  Account votes are a
        # distinct identity domain and may occur once per active membership.
        db.Index('uq_media_vote_membership', 'media_id', 'created_by_membership_id', unique=True,
                 sqlite_where=db.text('created_by_membership_id IS NOT NULL'),
                 postgresql_where=db.text('created_by_membership_id IS NOT NULL')),
        db.CheckConstraint('value IN (-1, 1)', name='ck_media_vote_value'),
    )


class MultipartUploadSession(db.Model):
    """Server-owned authorization boundary for one R2 multipart media upload."""
    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    # Existing multipart upload ids address legacy object keys and cannot be
    # safely resumed under a future tenant prefix without an R2-side copy.
    is_legacy = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    r2_upload_id = db.Column(db.String(200), nullable=False)
    object_key = db.Column(db.String(300), nullable=False)
    original_filename = db.Column(db.String(200), nullable=False)
    content_type = db.Column(db.String(100), nullable=False)
    declared_bytes = db.Column(db.BigInteger, nullable=False)
    song_id = db.Column(db.Integer, db.ForeignKey('song.id'), nullable=False)
    rehearsal_id = db.Column(db.Integer, db.ForeignKey('rehearsal.id'), nullable=True)
    status = db.Column(db.String(20), nullable=False, default='initiated')
    # The raw capability is returned only once by initiate.  Session IDs are
    # deliberately not sufficient to read or mutate an upload.
    capability_token_hash = db.Column(db.String(255), nullable=True)
    media_id = db.Column(db.Integer, db.ForeignKey('media.id'), nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    expires_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc) + timedelta(hours=24), nullable=False)
    completed_at = db.Column(db.DateTime, nullable=True)
    completion_started_at = db.Column(db.DateTime, nullable=True)

    parts = db.relationship('MultipartUploadPart', backref='session', lazy=True,
                            cascade='all, delete-orphan', order_by='MultipartUploadPart.part_number')


class MultipartUploadPart(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.String(36), db.ForeignKey('multipart_upload_session.id'), nullable=False)
    part_number = db.Column(db.Integer, nullable=False)
    etag = db.Column(db.String(500), nullable=True)
    uploaded_bytes = db.Column(db.BigInteger, nullable=True)
    checksum = db.Column(db.String(200), nullable=True)
    acknowledged_at = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (db.UniqueConstraint('session_id', 'part_number', name='uq_multipart_session_part'),)


class DirectUploadSession(db.Model):
    """One capability-bound v2 presigned PUT reservation.

    Direct uploads have no R2 multipart upload id to recover, so their
    reservation and completion idempotency must be stored separately from the
    legacy multipart tables.
    """
    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=False,
                                         index=True)
    kind = db.Column(db.String(20), nullable=False)
    object_key = db.Column(db.String(500), nullable=False)
    original_filename = db.Column(db.String(200), nullable=False)
    content_type = db.Column(db.String(100), nullable=False)
    declared_bytes = db.Column(db.BigInteger, nullable=False)
    song_id = db.Column(db.Integer, db.ForeignKey('song.id'), nullable=True)
    rehearsal_id = db.Column(db.Integer, db.ForeignKey('rehearsal.id'), nullable=True)
    member_id = db.Column(db.Integer, db.ForeignKey('member.id'), nullable=True)
    title = db.Column(db.String(200), nullable=True)
    status = db.Column(db.String(20), nullable=False, default='initiated', server_default='initiated')
    capability_token_hash = db.Column(db.String(255), nullable=False)
    media_id = db.Column(db.Integer, db.ForeignKey('media.id'), nullable=True)
    personal_log_id = db.Column(db.Integer, db.ForeignKey('personal_log.id'), nullable=True)
    result_gallery_image_id = db.Column(db.Integer, db.ForeignKey('gallery_image.id'), nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    expires_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc) + timedelta(hours=24), nullable=False)
    completed_at = db.Column(db.DateTime, nullable=True)
    completion_started_at = db.Column(db.DateTime, nullable=True)

    __table_args__ = (
        db.CheckConstraint("kind IN ('media', 'personal_log', 'gallery')", name='ck_direct_upload_session_kind'),
        db.CheckConstraint('declared_bytes > 0', name='ck_direct_upload_session_bytes'),
        db.CheckConstraint("status IN ('initiated', 'completing', 'expiring', 'completed', 'expired', 'failed')",
                           name='ck_direct_upload_session_status'),
        db.CheckConstraint(
            "(kind = 'media' AND song_id IS NOT NULL AND member_id IS NULL) OR "
            "(kind = 'personal_log' AND song_id IS NULL AND rehearsal_id IS NULL AND member_id IS NOT NULL) OR "
            "(kind = 'gallery' AND song_id IS NULL AND rehearsal_id IS NULL AND member_id IS NULL)",
            name='ck_direct_upload_session_target',
        ),
    )


class SongSuggestion(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    visibility = db.Column(db.String(20), nullable=False, default='PUBLIC', server_default='PUBLIC')
    title = db.Column(db.String(100), nullable=False)
    artist = db.Column(db.String(100), nullable=False)
    link = db.Column(db.String(500), nullable=False)
    memo = db.Column(db.Text, nullable=True)
    thumbs_up = db.Column(db.Integer, default=0)
    thumbs_down = db.Column(db.Integer, default=0)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    __table_args__ = (db.CheckConstraint("visibility IN ('PUBLIC', 'MEMBERS')", name='ck_song_suggestion_visibility'),)

    def to_dict(self):
        return {
            'id': self.id,
            'title': self.title,
            'artist': self.artist,
            'link': self.link,
            'memo': self.memo,
            'thumbs_up': self.thumbs_up,
            'thumbs_down': self.thumbs_down,
            'created_at': self.created_at.isoformat() if self.created_at else None,
        }


class Member(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    linked_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True, index=True)
    name = db.Column(db.String(100), nullable=False)
    instrument = db.Column(db.String(100), nullable=False)
    biography = db.Column(db.Text, nullable=False, default='', server_default=text("''"))
    positions_json = db.Column(db.Text, nullable=False, default='[]', server_default='[]')
    custom_position = db.Column(db.String(50), nullable=False, default='', server_default=text("''"))
    profile_revision = db.Column(db.Integer, nullable=False, default=0, server_default='0')
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        db.UniqueConstraint('band_id', 'linked_user_id', name='uq_member_band_linked_user'),
        db.CheckConstraint('profile_revision >= 0', name='ck_member_profile_revision'),
    )

    def to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'instrument': self.instrument,
            'created_at': self.created_at.isoformat() if self.created_at else None,
        }


class PersonalLog(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    visibility = db.Column(db.String(20), nullable=False, default='PUBLIC', server_default='PUBLIC')
    member_id = db.Column(db.Integer, db.ForeignKey('member.id'), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    filename = db.Column(db.String(200), nullable=False)
    object_key = db.Column(db.String(500), nullable=True)
    original_filename = db.Column(db.String(200), nullable=True)
    file_type = db.Column(db.String(20), nullable=False)
    file_size = db.Column(db.Integer, nullable=True)
    transcoding_status = db.Column(db.String(20), default='not_required', nullable=False)
    audio_filename = db.Column(db.String(200), nullable=True)
    audio_object_key = db.Column(db.String(500), nullable=True)
    processing_error = db.Column(db.String(500), nullable=True)
    processing_started_at = db.Column(db.DateTime, nullable=True)
    processing_completed_at = db.Column(db.DateTime, nullable=True)
    processing_attempts = db.Column(db.Integer, default=0, nullable=False)
    processing_heartbeat_at = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))

    member = db.relationship('Member', backref=db.backref('personal_logs', lazy=True, cascade='all, delete-orphan'))
    comments = db.relationship('Comment', backref='personal_log', lazy=True, cascade='all, delete-orphan',
                               foreign_keys='Comment.personal_log_id')
    __table_args__ = (
        db.CheckConstraint("visibility IN ('PUBLIC', 'MEMBERS')", name='ck_personal_log_visibility'),
        db.Index('ix_personal_log_band_member_visibility_created_id',
                 'band_id', 'member_id', 'visibility', 'created_at', 'id'),
    )

    def to_dict(self):
        from media_processing import processing_fields
        fields = processing_fields(self, 'personal_logs')
        return {
            'id': self.id,
            'member_id': self.member_id,
            'member_name': self.member.name if self.member and self.member.band_id == self.band_id else None,
            'title': self.title,
            'filename': self.original_filename or self.filename,
            'file_type': self.file_type,
            'file_size': self.file_size,
            **fields,
            'comment_count': sum(comment.band_id == self.band_id for comment in self.comments),
            'created_at': self.created_at.isoformat() if self.created_at else None,
        }


class SongSuggestionVote(db.Model):
    """Account-owned vote state for a tenant-scoped song suggestion.

    The nullable membership column deliberately mirrors ``MediaVote`` so the
    partial unique index has the same safe shape if a future legacy import
    needs to retain an unauthenticated row.  The v2 route only ever writes an
    active membership and never accepts a browser/device identity.
    """
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    suggestion_id = db.Column(db.Integer, db.ForeignKey('song_suggestion.id', ondelete='CASCADE'), nullable=False,
                              index=True)
    voter_user_id = db.Column(db.Integer, db.ForeignKey('app_user.id'), nullable=True, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    is_legacy = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    value = db.Column(db.Integer, nullable=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc), nullable=False)
    voter = db.relationship('AppUser', foreign_keys=[voter_user_id])

    __table_args__ = (
        db.Index('uq_song_suggestion_vote_user', 'suggestion_id', 'voter_user_id', unique=True,
                 sqlite_where=db.text('voter_user_id IS NOT NULL'),
                 postgresql_where=db.text('voter_user_id IS NOT NULL')),
        db.CheckConstraint('value IN (-1, 1)', name='ck_song_suggestion_vote_value'),
    )


class PersonalLogMultipartUploadSession(db.Model):
    """Server-owned multipart session for a member's personal log."""
    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True)
    is_legacy = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    r2_upload_id = db.Column(db.String(200), nullable=False)
    object_key = db.Column(db.String(300), nullable=False)
    original_filename = db.Column(db.String(200), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    content_type = db.Column(db.String(100), nullable=False)
    declared_bytes = db.Column(db.BigInteger, nullable=False)
    member_id = db.Column(db.Integer, db.ForeignKey('member.id'), nullable=False)
    status = db.Column(db.String(20), nullable=False, default='initiated')
    capability_token_hash = db.Column(db.String(255), nullable=True)
    personal_log_id = db.Column(db.Integer, db.ForeignKey('personal_log.id'), nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    expires_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc) + timedelta(hours=24), nullable=False)
    completed_at = db.Column(db.DateTime, nullable=True)
    completion_started_at = db.Column(db.DateTime, nullable=True)
    parts = db.relationship('PersonalLogMultipartUploadPart', backref='session', lazy=True,
                            cascade='all, delete-orphan', order_by='PersonalLogMultipartUploadPart.part_number')
    __table_args__ = (db.Index('ix_pl_multipart_session_creator', 'created_by_membership_id'),)


class PersonalLogMultipartUploadPart(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    session_id = db.Column(db.String(36), db.ForeignKey('personal_log_multipart_upload_session.id'), nullable=False)
    part_number = db.Column(db.Integer, nullable=False)
    etag = db.Column(db.String(500), nullable=True)
    uploaded_bytes = db.Column(db.BigInteger, nullable=True)
    checksum = db.Column(db.String(200), nullable=True)
    acknowledged_at = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    __table_args__ = (db.UniqueConstraint('session_id', 'part_number', name='uq_personal_log_multipart_session_part'),)


rehearsal_songs = db.Table('rehearsal_songs',
    db.Column('rehearsal_id', db.Integer, db.ForeignKey('rehearsal.id'), primary_key=True),
    db.Column('song_id', db.Integer, db.ForeignKey('song.id'), primary_key=True)
)


class Rehearsal(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    visibility = db.Column(db.String(20), nullable=False, default='PUBLIC', server_default='PUBLIC')
    title = db.Column(db.String(200), nullable=False)
    rehearsal_type = db.Column(db.String(20), nullable=False, default='UNCLASSIFIED', server_default='UNCLASSIFIED')
    date = db.Column(db.Date, nullable=False)
    start_date = db.Column(db.Date, nullable=True)
    end_date = db.Column(db.Date, nullable=True)
    time = db.Column(db.String(20), nullable=True)
    location = db.Column(db.String(200), nullable=True)
    latitude = db.Column(db.Float, nullable=True)
    longitude = db.Column(db.Float, nullable=True)
    memo = db.Column(db.Text, nullable=True)
    color = db.Column(db.String(7), default='#ffd32a')
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc))

    songs = db.relationship('Song', secondary=rehearsal_songs, backref='rehearsals', lazy=True)
    __table_args__ = (
        db.CheckConstraint("visibility IN ('PUBLIC', 'MEMBERS')", name='ck_rehearsal_visibility'),
        db.CheckConstraint("rehearsal_type IN ('REGULAR', 'EXTRA', 'LIVE', 'OTHER', 'UNCLASSIFIED')",
                           name='ck_rehearsal_type'),
        db.Index('ix_rehearsal_band_visibility_date_id', 'band_id', 'visibility', 'date', 'id'),
    )

    def to_dict(self, *, song_items=None, media_items=None):
        from content_restrictions import is_restricted, require_unrestricted
        require_unrestricted(self)
        songs = self.songs if song_items is None else song_items
        media = self.media_files if media_items is None else media_items
        return {
            'id': self.id,
            'title': self.title,
            'rehearsal_type': self.rehearsal_type,
            'date': self.date.isoformat() if self.date else None,
            'start_date': self.start_date.isoformat() if self.start_date else None,
            'end_date': self.end_date.isoformat() if self.end_date else None,
            'time': self.time,
            'location': self.location,
            'latitude': self.latitude,
            'longitude': self.longitude,
            'memo': self.memo,
            'color': self.color,
            'songs': [{'id': s.id, 'title': s.title, 'artist': s.artist}
                      for s in songs if s.band_id == self.band_id and not is_restricted(s)],
            'media_count': sum(item.band_id == self.band_id and not is_restricted(item) for item in media),
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
        }


class Announcement(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    visibility = db.Column(db.String(20), nullable=False, default='PUBLIC', server_default='PUBLIC')
    content = db.Column(db.Text, nullable=False)
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc),
                           onupdate=lambda: datetime.now(timezone.utc))
    __table_args__ = (
        db.UniqueConstraint('band_id', name='uq_announcement_band'),
        db.CheckConstraint("visibility IN ('PUBLIC', 'MEMBERS')", name='ck_announcement_visibility'),
    )

    def to_dict(self):
        return {
            'id': self.id,
            'content': self.content,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
        }


class GalleryImage(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    visibility = db.Column(db.String(20), nullable=False, default='PUBLIC', server_default='PUBLIC')
    filename = db.Column(db.String(200), nullable=False)
    object_key = db.Column(db.String(500), nullable=True)
    original_filename = db.Column(db.String(200), nullable=True)
    file_size = db.Column(db.Integer, nullable=True)
    is_featured = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))
    __table_args__ = (
        db.CheckConstraint("visibility IN ('PUBLIC', 'MEMBERS')", name='ck_gallery_image_visibility'),
        db.Index('uq_gallery_image_band_id', 'band_id', 'id', unique=True),
        db.Index('uq_gallery_image_featured_band', 'band_id', unique=True,
                 sqlite_where=db.text('is_featured IS TRUE'), postgresql_where=db.text('is_featured IS TRUE')),
        db.Index('ix_gallery_image_band_visibility_created_id', 'band_id', 'visibility', 'created_at', 'id'),
    )

    def to_dict(self):
        from storage import storage
        from deletion_service import is_pending_deletion
        from content_restrictions import require_unrestricted
        require_unrestricted(self)
        pending = is_pending_deletion('gallery', self.id, self.band_id)
        visible = True
        from flask import has_request_context
        if has_request_context():
            from legacy_read_visibility import legacy_item_visible, legacy_read_scope
            from content_visibility import gallery_visibility
            scope = legacy_read_scope(self.band_id)
            visible = legacy_item_visible(scope, gallery_visibility(scope, self))
        return {
            'id': self.id,
            'filename': self.original_filename or self.filename,
            'file_size': self.file_size,
            'is_featured': self.is_featured,
            'url': None if pending or not visible else storage.generate_url(
                self.object_key or f'gallery/{self.filename}',
            ),
            'created_at': self.created_at.isoformat() if self.created_at else None,
        }


class BandLogo(db.Model):
    """One optional same-band gallery selection for the workspace logo."""
    __tablename__ = 'band_logo'

    band_id = db.Column(db.Integer, db.ForeignKey('band.id', ondelete='CASCADE'),
                        primary_key=True, autoincrement=False)
    gallery_image_id = db.Column(db.Integer, nullable=False)

    __table_args__ = (
        ForeignKeyConstraint(
            ['band_id', 'gallery_image_id'], ['gallery_image.band_id', 'gallery_image.id'],
            ondelete='CASCADE', name='fk_band_logo_gallery_image_same_band',
        ),
    )


class Comment(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    # Denormalized scope is filled from media, personal log, or parent comment.
    band_id = db.Column(db.Integer, db.ForeignKey('band.id'), nullable=False, index=True)
    created_by_membership_id = db.Column(db.Integer, db.ForeignKey('band_membership.id'), nullable=True, index=True)
    is_legacy = db.Column(db.Boolean, nullable=False, default=False, server_default='0')
    media_id = db.Column(db.Integer, db.ForeignKey('media.id'), nullable=True)
    personal_log_id = db.Column(db.Integer, db.ForeignKey('personal_log.id'), nullable=True)
    parent_id = db.Column(db.Integer, db.ForeignKey('comment.id'), nullable=True)
    author = db.Column(db.String(50), nullable=False)
    # v1 comments retain their password hash.  Account-owned v2 comments do
    # not accept or create a password, so the legacy column must be nullable.
    password_hash = db.Column(db.String(200), nullable=True)
    content = db.Column(db.Text, nullable=False)
    # A media playback offset in seconds.  This remains nullable so comments
    # written before timestamp links, and ordinary text comments, retain the
    # same representation.
    timestamp_seconds = db.Column(db.Float, nullable=True)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))

    replies = db.relationship('Comment', backref=db.backref('parent', remote_side='Comment.id'),
                              cascade='all, delete-orphan', lazy=True)

    __table_args__ = (
        db.Index('ix_comment_band_media_parent_created_id',
                 'band_id', 'media_id', 'parent_id', 'created_at', 'id'),
        db.Index('ix_comment_band_personal_log_parent_created_id',
                 'band_id', 'personal_log_id', 'parent_id', 'created_at', 'id'),
    )

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)

    def to_dict(self):
        from content_restrictions import is_restricted, require_unrestricted
        require_unrestricted(self)
        return {
            'id': self.id,
            'media_id': self.media_id,
            'personal_log_id': self.personal_log_id,
            'parent_id': self.parent_id,
            'author': self.author,
            'content': self.content,
            'timestamp_seconds': self.timestamp_seconds,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'replies': [reply.to_dict() for reply in self.replies
                        if reply.band_id == self.band_id and not is_restricted(reply)],
        }


class TenantScopeUnavailable(RuntimeError):
    """Raised only outside an HTTP request that the readiness gate catches."""


def _legacy_band_id(connection):
    state = connection.execute(text(
        "SELECT status FROM tenant_backfill_state WHERE key = 'phase4_tenant_scope'"
    )).scalar_one_or_none()
    if state != 'validated':
        # Isolated unit fixtures deliberately use full metadata without an
        # Alembic history; they are not a production compatibility path.
        try:
            from flask import current_app
            if current_app.testing:
                return None
        except RuntimeError:
            pass
        raise TenantScopeUnavailable('Phase 4 tenant backfill is not validated.')
    # The import tenant remains the v1 boundary after an owner claims it.
    # Typed Boolean predicates work on both SQLite and PostgreSQL; creator
    # identity is ownership metadata, not an import-tenant eligibility gate.
    band_id = connection.execute(
        select(Band.id).where(Band.is_legacy_import.is_(True))
    ).scalar_one_or_none()
    if band_id is None:
        raise TenantScopeUnavailable('Validated legacy tenant band is missing.')
    return band_id


def validated_legacy_band_id(connection):
    """Return the sole validated v1 import tenant for legacy HTTP writers.

    Keep all legacy-target resolution on the same validation marker and
    import-band predicate as the ORM before-insert guard.
    """
    return _legacy_band_id(connection)


def _parent_band(connection, table, record_id):
    if record_id is None:
        return None
    return connection.execute(text(f'SELECT band_id FROM {table} WHERE id = :id'), {'id': record_id}).scalar_one_or_none()


def _assign_legacy_scope(mapper, connection, target):
    """Central dual-write guard for legacy v1 ORM writers after backfill."""
    if isinstance(target, Member):
        profile_membership_id = getattr(target, '_trusted_profile_membership_id', None)
        if profile_membership_id is not None:
            membership = connection.execute(text(
                'SELECT bm.band_id, bm.user_id, bm.status, au.status, au.email_verified '
                'FROM band_membership AS bm JOIN app_user AS au ON au.id = bm.user_id '
                'WHERE bm.id = :id'
            ), {'id': profile_membership_id}).one_or_none()
            if (membership is None or membership[2] != 'active' or membership[3] != 'active'
                    or not membership[4] or target.band_id != membership[0]
                    or target.linked_user_id != membership[1]):
                raise TenantScopeUnavailable('Linked profile requires its active verified membership.')
            return
    # Authenticated v2 writers explicitly bind the active membership that
    # owns the operation.  Permit that narrower contract before resolving the
    # immutable legacy-import tenant, while retaining a database-side check
    # that both the membership and any parent belong to the same band.
    membership_id = getattr(target, 'created_by_membership_id', None)
    if membership_id is not None:
        membership_band = connection.execute(text(
            'SELECT band_id FROM band_membership WHERE id = :id'
        ), {'id': membership_id}).scalar_one_or_none()
        if membership_band is None or target.band_id != membership_band:
            raise TenantScopeUnavailable('Authenticated writer membership is outside the target tenant.')
        parent = None
        if isinstance(target, (Media, MultipartUploadSession, SongVote)):
            parent = _parent_band(connection, 'song', target.song_id)
        elif isinstance(target, (PersonalLog, PersonalLogMultipartUploadSession)):
            parent = _parent_band(connection, 'member', target.member_id)
        elif isinstance(target, MediaVote):
            parent = _parent_band(connection, 'media', target.media_id)
        elif isinstance(target, Comment):
            parent = _parent_band(connection, 'media', target.media_id) if target.media_id is not None else (
                _parent_band(connection, 'personal_log', target.personal_log_id)
                if target.personal_log_id is not None else _parent_band(connection, 'comment', target.parent_id)
            )
        if parent is not None and parent != target.band_id:
            raise TenantScopeUnavailable('Authenticated writer parent is outside the target tenant.')
        return
    legacy_band_id = _legacy_band_id(connection)
    if legacy_band_id is None:
        return
    parent = None
    if isinstance(target, (Media, MultipartUploadSession, SongVote)):
        parent = _parent_band(connection, 'song', target.song_id)
    elif isinstance(target, (PersonalLog, PersonalLogMultipartUploadSession)):
        parent = _parent_band(connection, 'member', target.member_id)
    elif isinstance(target, MediaVote):
        parent = _parent_band(connection, 'media', target.media_id)
    elif isinstance(target, Comment):
        if target.media_id is not None:
            parent = _parent_band(connection, 'media', target.media_id)
        elif target.personal_log_id is not None:
            parent = _parent_band(connection, 'personal_log', target.personal_log_id)
        else:
            parent = _parent_band(connection, 'comment', target.parent_id)
    if parent is not None and parent != legacy_band_id:
        raise TenantScopeUnavailable('Parent record is outside the legacy tenant.')
    if target.band_id is None:
        target.band_id = parent or legacy_band_id
    if target.band_id != legacy_band_id:
        raise TenantScopeUnavailable('v1 writer cannot create a non-legacy tenant record.')
    if hasattr(target, 'visibility') and target.visibility is None:
        target.visibility = 'PUBLIC'


for _scoped_model in (Song, Rehearsal, Media, Member, PersonalLog, GalleryImage,
                      Announcement, SongSuggestion, Comment, SongVote, MediaVote,
                      MultipartUploadSession, PersonalLogMultipartUploadSession):
    event.listen(_scoped_model, 'before_insert', _assign_legacy_scope)
