/**
 * Trigger DDL for the realtime pipeline (src/lib/chat-pubsub.ts).
 *
 * Every INSERT/UPDATE/DELETE on the chat + notification tables calls
 * pg_notify('chat_event' | 'notification_event', <json ids>). Payloads carry
 * IDs only (Postgres caps NOTIFY payloads at 8000 bytes); the SSE route
 * hydrates what it needs.
 *
 * Applied on every (re)connect of the LISTEN client, WITHOUT table locks in the
 * steady state:
 *   - the functions are always `CREATE OR REPLACE`d (no table lock);
 *   - a trigger is (re)created only when it is missing or its version marker
 *     (COMMENT ON TRIGGER = PUBSUB_TRIGGER_VERSION) differs. DROP TRIGGER takes
 *     an ACCESS EXCLUSIVE lock on its table, so that happens once per version
 *     bump, one table at a time, under the connection's lock_timeout.
 * Bump PUBSUB_TRIGGER_VERSION whenever a trigger definition below changes
 * (a function body change alone needs no bump). PostgreSQL 13: no
 * CREATE OR REPLACE TRIGGER.
 *
 * OGS-314: `chat_event` also carries `work_item_status` (a work item / subtask
 * status changed — ids only). Those triggers sit on the big work tables, so
 * they are NOT (re)created here on every connect: they ship once with the
 * release in prisma/sql/2026-12-27-ogs314-task-status-notify.sql.
 */

export const PUBSUB_FUNCTIONS_DDL = `
-- Message events
CREATE OR REPLACE FUNCTION chat_message_notify() RETURNS trigger AS $$
DECLARE
  payload json;
BEGIN
  IF TG_OP = 'INSERT' THEN
    payload := json_build_object(
      'type', 'new_message',
      'channelId', NEW."channelId",
      'messageId', NEW.id,
      'parentId', NEW."parentId",
      'authorId', NEW."authorId"
    );
  ELSIF TG_OP = 'UPDATE' THEN
    payload := json_build_object(
      'type', 'edit_message',
      'channelId', NEW."channelId",
      'messageId', NEW.id
    );
  ELSIF TG_OP = 'DELETE' THEN
    payload := json_build_object(
      'type', 'delete_message',
      'channelId', OLD."channelId",
      'messageId', OLD.id
    );
  END IF;
  PERFORM pg_notify('chat_event', payload::text);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- Reaction events
CREATE OR REPLACE FUNCTION chat_reaction_notify() RETURNS trigger AS $$
DECLARE
  payload json;
  chan text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT "channelId" INTO chan FROM chat_message WHERE id = NEW."messageId";
    payload := json_build_object(
      'type', 'reaction',
      'channelId', chan,
      'messageId', NEW."messageId",
      'emoji', NEW.emoji,
      'userId', NEW."userId",
      'added', true
    );
  ELSE
    SELECT "channelId" INTO chan FROM chat_message WHERE id = OLD."messageId";
    payload := json_build_object(
      'type', 'reaction',
      'channelId', chan,
      'messageId', OLD."messageId",
      'emoji', OLD.emoji,
      'userId', OLD."userId",
      'added', false
    );
  END IF;
  PERFORM pg_notify('chat_event', payload::text);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- Channel member events (invalidate membership cache)
CREATE OR REPLACE FUNCTION channel_member_notify() RETURNS trigger AS $$
DECLARE
  payload json;
BEGIN
  IF TG_OP = 'INSERT' THEN
    payload := json_build_object('type', 'membership_changed', 'userId', NEW."userId", 'channelId', NEW."channelId");
  ELSE
    payload := json_build_object('type', 'membership_changed', 'userId', OLD."userId", 'channelId', OLD."channelId");
  END IF;
  PERFORM pg_notify('chat_event', payload::text);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- Notification events
CREATE OR REPLACE FUNCTION notification_notify() RETURNS trigger AS $$
DECLARE
  payload json;
BEGIN
  IF TG_OP = 'INSERT' THEN
    payload := json_build_object(
      'type', 'notification_new',
      'userId', NEW."userId",
      'notificationId', NEW.id
    );
  ELSIF TG_OP = 'UPDATE' THEN
    -- Only fire on read transitions (false -> true)
    IF OLD.read = false AND NEW.read = true THEN
      payload := json_build_object(
        'type', 'notification_read',
        'userId', NEW."userId",
        'notificationId', NEW.id
      );
    ELSE
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    payload := json_build_object(
      'type', 'notification_deleted',
      'userId', OLD."userId",
      'notificationId', OLD.id
    );
  END IF;
  PERFORM pg_notify('notification_event', payload::text);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- Channel events (public-channel visibility cache + sidebar refresh).
-- UPDATE only when the visible identity changes, not on every updatedAt bump.
CREATE OR REPLACE FUNCTION chat_channel_notify() RETURNS trigger AS $$
DECLARE
  payload json;
BEGIN
  IF TG_OP = 'DELETE' THEN
    payload := json_build_object('type', 'channel_changed', 'channelId', OLD.id, 'channelType', OLD.type, 'op', TG_OP);
  ELSE
    payload := json_build_object('type', 'channel_changed', 'channelId', NEW.id, 'channelType', NEW.type, 'op', TG_OP);
  END IF;
  PERFORM pg_notify('chat_event', payload::text);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
`;

/** Version marker stored as the trigger's comment. */
export const PUBSUB_TRIGGER_VERSION = "arena-pubsub:v1";

export interface PubSubTrigger {
  name: string;
  table: string;
  /** Everything after `CREATE TRIGGER <name>`. */
  definition: string;
}

export const PUBSUB_TRIGGERS: readonly PubSubTrigger[] = [
  {
    name: "chat_message_notify_trg",
    table: "chat_message",
    definition: "AFTER INSERT OR UPDATE OR DELETE ON chat_message FOR EACH ROW EXECUTE FUNCTION chat_message_notify()",
  },
  {
    name: "chat_reaction_notify_trg",
    table: "chat_reaction",
    definition: "AFTER INSERT OR DELETE ON chat_reaction FOR EACH ROW EXECUTE FUNCTION chat_reaction_notify()",
  },
  {
    name: "channel_member_notify_trg",
    table: "channel_member",
    definition: "AFTER INSERT OR DELETE ON channel_member FOR EACH ROW EXECUTE FUNCTION channel_member_notify()",
  },
  {
    name: "notification_notify_trg",
    table: "notification",
    definition: "AFTER INSERT OR UPDATE OR DELETE ON notification FOR EACH ROW EXECUTE FUNCTION notification_notify()",
  },
  {
    name: "chat_channel_notify_trg",
    table: "chat_channel",
    definition: "AFTER INSERT OR DELETE OR UPDATE OF type, name ON chat_channel FOR EACH ROW EXECUTE FUNCTION chat_channel_notify()",
  },
];

/** One implicit transaction: the trigger is never missing, and a failure rolls it all back. */
export function recreateTriggerSql(trigger: PubSubTrigger): string {
  return [
    `DROP TRIGGER IF EXISTS ${trigger.name} ON ${trigger.table}`,
    `CREATE TRIGGER ${trigger.name} ${trigger.definition}`,
    `COMMENT ON TRIGGER ${trigger.name} ON ${trigger.table} IS '${PUBSUB_TRIGGER_VERSION}'`,
  ].join(";\n");
}
