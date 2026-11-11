/**
 * Additive canvas membership helpers for schemaVersion 2.
 *
 * This module does not replace pkm.validate. Call validateCanvasMembership after
 * its existing topic/group checks. Nothing here writes, normalizes, or migrates
 * a stored workspace. Missing memberIds means a legacy geometric frame; [] is
 * an explicit, empty group. Topic parentId is hierarchy; group parentId is the
 * canvas scope. Group IDs are never members or hierarchy parents.
 *
 * The write capability only negotiates client behavior. It is not permission,
 * authentication, or a substitute for owner, origin, operation-lease, or CAS
 * checks. Do not advertise it until every canvas mutation understands members.
 */

export const CANVAS_MEMBERSHIP_CAPABILITY = 'canvas-membership-v1';
export const CANVAS_MEMBERSHIP_HEADER = 'X-PKM-Canvas-Membership';
export const MAX_EXPLICIT_CANVAS_GROUPS = 10000;
export const MAX_CANVAS_GROUP_MEMBERS = 10000;

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const validId = value => typeof value === 'string' && value.length <= 200 && Boolean(value.trim());
const invalid = (message, code = 'canvas_membership_invalid') => {
  throw Object.assign(new Error(message), {status: 400, code});
};
const incompatible = () => {
  throw Object.assign(new Error('此页面不支持画布成员操作，请刷新后重试'), {
    status: 409,
    code: 'canvas_membership_client_required',
  });
};

/** Compare scopes without changing the stored parentId representation. */
export function canvasScope(parentId) {
  if (parentId === undefined || parentId === null || parentId === '') return '';
  if (!validId(parentId)) invalid('画布所属层级无效');
  return parentId;
}

/** Presence, not truthiness: a present null/undefined value must be rejected. */
export function hasExplicitCanvasMembership(group) {
  return record(group) && own(group, 'memberIds');
}

// Match existing base-schema identity rules without introducing global group
// uniqueness validation. In particular, pre-existing duplicate legacy IDs are
// indexed as arrays rather than silently resolved with Map's last-write wins.
function indexState(state) {
  if (!record(state) || !Array.isArray(state.topics)) invalid('画布主题列表无效');
  const groups = state.canvasGroups == null ? [] : state.canvasGroups;
  if (!Array.isArray(groups)) invalid('画布分组列表无效');
  const topics = new Map();
  for (const topic of state.topics) {
    if (!record(topic) || !validId(topic.id) || topics.has(topic.id)) invalid('画布主题 ID 无效');
    topics.set(topic.id, topic);
  }
  const groupsById = new Map();
  for (const group of groups) {
    // The old schema permits a whitespace-only group ID. Leave it alone unless
    // this group is explicitly adopted or a new group tries to use that ID.
    if (!record(group) || typeof group.id !== 'string' || !group.id || group.id.length > 200) {
      invalid('画布分组 ID 无效');
    }
    if (!groupsById.has(group.id)) groupsById.set(group.id, []);
    groupsById.get(group.id).push(group);
  }
  return {topics, groups, groupsById};
}

function validateMemberList(group) {
  if (!Array.isArray(group.memberIds) || group.memberIds.length > MAX_CANVAS_GROUP_MEMBERS) {
    invalid('画布成员列表无效或超过上限');
  }
  const seen = new Set();
  // for...of also rejects array holes as undefined when used before JSON decode.
  for (const memberId of group.memberIds) {
    if (!validId(memberId) || seen.has(memberId)) invalid('画布成员 ID 无效或重复');
    seen.add(memberId);
  }
}

function inspectMembership(state) {
  const index = indexState(state);
  const explicit = new Map();
  const memberOwners = new Map();
  for (const group of index.groups) {
    if (!hasExplicitCanvasMembership(group)) continue;
    if (!validId(group.id) || index.groupsById.get(group.id).length !== 1 || index.topics.has(group.id)) {
      invalid('成员分组 ID 存在冲突', 'canvas_group_id_conflict');
    }
    if (explicit.size >= MAX_EXPLICIT_CANVAS_GROUPS) invalid('成员分组数量超过上限');
    validateMemberList(group);
    const scope = canvasScope(group.parentId);
    if (scope && !index.topics.has(scope)) invalid('成员分组所属画布不存在');
    for (const memberId of group.memberIds) {
      const topic = index.topics.get(memberId);
      if (!topic) invalid('画布成员主题不存在');
      if (canvasScope(topic.parentId) !== scope) invalid('画布成员必须属于同一级画布');
      if (memberOwners.has(memberId)) invalid('一个主题只能属于一个成员分组');
      if (memberOwners.size >= MAX_CANVAS_GROUP_MEMBERS) invalid('画布成员总数超过上限');
      memberOwners.set(memberId, group.id);
    }
    explicit.set(group.id, group);
  }
  return {...index, explicit, memberOwners};
}

/** Pure additive validation. Returns the exact input; no defaults are saved. */
export function validateCanvasMembership(state) {
  inspectMembership(state);
  return state;
}

/** All future ID-targeted group commands must reject ambiguous legacy targets. */
export function requireUniqueCanvasGroup(state, groupId) {
  if (!validId(groupId)) invalid('画布分组 ID 无效');
  const matches = indexState(state).groupsById.get(groupId) || [];
  if (matches.length !== 1) invalid('画布分组不存在或 ID 不唯一', 'canvas_group_id_conflict');
  return matches[0];
}

/** New IDs cannot collide with either kind of canvas record. */
export function assertAvailableCanvasGroupId(state, groupId) {
  const index = indexState(state);
  if (!validId(groupId) || index.groupsById.has(groupId) || index.topics.has(groupId)) {
    invalid('新分组 ID 已存在或无效', 'canvas_group_id_conflict');
  }
  return groupId;
}

function assertNewIdentities(before, after, restoredLegacyIds = new Set()) {
  for (const [id, groups] of after.groupsById) {
    const oldCount = before.groupsById.get(id)?.length || 0;
    // Preserve existing duplicate legacy records, but never add to a collision.
    if (groups.length > 1 && groups.length > oldCount && !restoredLegacyIds.has(id)) {
      invalid('新分组 ID 存在冲突', 'canvas_group_id_conflict');
    }
    if (!oldCount && (!validId(id) || before.topics.has(id) || after.topics.has(id)) && !restoredLegacyIds.has(id)) {
      invalid('新分组 ID 存在冲突', 'canvas_group_id_conflict');
    }
  }
  for (const id of after.topics.keys()) {
    if (!before.topics.has(id) && (before.groupsById.has(id) || after.groupsById.has(id)) && !restoredLegacyIds.has(id)) {
      invalid('新主题 ID 与分组冲突', 'canvas_group_id_conflict');
    }
  }
  for (const id of after.explicit.keys()) {
    if ((before.groupsById.get(id)?.length || 0) > 1) {
      invalid('请先处理重复的分组 ID', 'canvas_group_id_conflict');
    }
  }
}

function sameMembers(left, right) {
  if (left.length !== right.length) return false;
  const ids = new Set(left);
  return right.every(id => ids.has(id));
}

// v100 uses sibling-order fallback positions when an axis is absent/null.
// Protect those positions too: insertion, deletion, or reordering elsewhere in
// the same canvas must not silently move a member whose saved axis is absent.
// This is a comparison only; no fallback coordinate is materialized or saved.
function siblingSlots(topics) {
  const counts = new Map();
  const slots = new Map();
  for (const topic of topics.values()) {
    const scope = canvasScope(topic.parentId);
    const slot = counts.get(scope) || 0;
    slots.set(topic.id, slot);
    counts.set(scope, slot + 1);
  }
  return slots;
}

function sameMemberGeometry(left, right, oldSlot, newSlot) {
  if (canvasScope(left.parentId) !== canvasScope(right.parentId)) return false;
  // Missing/null are the same unspecified axis in the existing renderer.
  for (const field of ['canvasX', 'canvasY']) {
    if ((left[field] ?? null) !== (right[field] ?? null)) return false;
  }
  // v100 converts width with Number(): null renders as 180, undefined as 260.
  // Do not coalesce them, or an old write could change a member's width.
  if (left.canvasW !== right.canvasW) return false;
  // Fixed-height cards must not silently revert to legacy automatic height.
  if (left.canvasH !== right.canvasH) return false;
  if (left.canvasX == null && oldSlot % 4 !== newSlot % 4) return false;
  if (left.canvasY == null && Math.floor(oldSlot / 4) !== Math.floor(newSlot / 4)) return false;
  return true;
}

/**
 * Guard an authenticated whole-state PUT after base validation/revision check
 * and before writeWorkspace. Both inputs are read-only snapshots.
 *
 * With no recognized capability, allow notes, research/library changes, member
 * text/color changes, group title/color changes, and unrelated canvas edits.
 * Require existing explicit groups, member sets, normalized scopes, frame
 * x/y/w/h, and member canvasX/Y/W/H (plus fallback slots) to remain unchanged.
 * A legacy geometric drag that moves an explicit frame OR one of its members
 * is rejected, even if the client preserves the unknown memberIds field.
 *
 * With the capability, require a valid final membership graph. An existing
 * explicit group may be deleted. Removing memberIds is allowed only by the
 * narrow restoreGroupIndexes signal used to undo adoption of a legacy frame. The
 * same signal can restore base-schema-valid legacy identity conflicts from an
 * undo snapshot; ordinary new records cannot introduce those conflicts.
 * Deleting a group leaves its topics intact unless the caller separately and
 * explicitly performs a topic deletion. No automatic repair happens here.
 */
export function assertCanvasMembershipWrite(previous, candidate, {capability, restoreGroupIndexes} = {}) {
  const before = inspectMembership(previous);
  const after = inspectMembership(candidate);
  const capable = capability === CANVAS_MEMBERSHIP_CAPABILITY;
  // Bounded indexes into the exact candidate preserve historical frame IDs
  // reversible. It is not proof of history or authorization. The UI derives it
  // only from an existing verified undo snapshot; owner/lease/CAS still apply.
  const restoring = new Set();
  if (restoreGroupIndexes !== undefined) {
    if (!capable || !Array.isArray(restoreGroupIndexes) || restoreGroupIndexes.length > MAX_EXPLICIT_CANVAS_GROUPS) {
      invalid('撤销分组成员的参数无效', 'canvas_membership_restore_invalid');
    }
    const descriptors = new Map(), seenIndexes = new Set();
    const fields = value => Object.keys(value).filter(key => key !== 'memberIds').sort();
    const signature = value => JSON.stringify(fields(value).map(key => [key, value[key]]));
    for (const index of restoreGroupIndexes) {
      if (!Number.isInteger(index) || index < 0 || index >= after.groups.length || seenIndexes.has(index)) {
        invalid('撤销分组位置无效或重复', 'canvas_membership_restore_invalid');
      }
      seenIndexes.add(index);
      const group = after.groups[index];
      // Base validation already accepted this exact candidate record, including
      // legacy blank/duplicate/topic-colliding IDs. Explicit groups are excluded.
      if (hasExplicitCanvasMembership(group)) invalid('撤销分组记录必须为旧式范围框', 'canvas_membership_restore_invalid');
      if (!descriptors.has(group.id)) descriptors.set(group.id, []);
      descriptors.get(group.id).push(group);
    }
    for (const [id, groups] of descriptors) {
      const matches = after.groupsById.get(id) || [];
      // Every surviving record with a restored legacy ID must be named, so an
      // ambiguous ID never resolves by Map order or restores only one duplicate.
      if (matches.length !== groups.length || matches.some(hasExplicitCanvasMembership)) {
        invalid('撤销分组记录与目标不一致', 'canvas_membership_restore_invalid');
      }
      const previous = before.groupsById.get(id) || [];
      const adopted = before.explicit.get(id);
      const restoringTopic = !before.topics.has(id) && after.topics.has(id);
      if (!adopted && matches.length <= previous.length && !restoringTopic) {
        invalid('没有需要恢复的分组记录', 'canvas_membership_restore_invalid');
      }
      if (adopted && (matches.length !== 1 || signature(adopted) !== signature(matches[0]))) {
        invalid('仅能撤销未改变其他属性的分组成员设置', 'canvas_membership_restore_invalid');
      }
      restoring.add(id);
    }
  }
  assertNewIdentities(before, after, restoring);
  if (capable) {
    for (const id of before.explicit.keys()) {
      if (after.groupsById.has(id) && !after.explicit.has(id) && !restoring.has(id)) {
        invalid('成员分组不能改为旧式分组', 'canvas_membership_downgrade');
      }
    }
    return candidate;
  }

  if (before.explicit.size !== after.explicit.size) incompatible();
  const oldSlots = before.explicit.size ? siblingSlots(before.topics) : null;
  const newSlots = after.explicit.size ? siblingSlots(after.topics) : null;
  for (const [id, group] of before.explicit) {
    const next = after.explicit.get(id);
    if (!next || canvasScope(group.parentId) !== canvasScope(next.parentId) ||
        !sameMembers(group.memberIds, next.memberIds) ||
        ['x', 'y', 'w', 'h'].some(field => group[field] !== next[field])) incompatible();
    for (const memberId of group.memberIds) {
      const oldTopic = before.topics.get(memberId);
      const nextTopic = after.topics.get(memberId);
      if (!nextTopic || !sameMemberGeometry(oldTopic, nextTopic, oldSlots.get(memberId), newSlots.get(memberId))) {
        incompatible();
      }
    }
  }
  return candidate;
}

/**
 * Explicit mutation-time cleanup, never called on GET, validation, or raw PUT.
 *
 * The caller first creates candidate with its intended topic deletion/reparent
 * edits (including any chosen descendant cascade, edges and item links). This
 * helper then removes memberships of deleted topics and memberships whose
 * reparented topic left the group's scope. It removes frames whose scope topic
 * was actually deleted in this mutation, including legacy frames in that scope.
 * It never discovers members by geometry, joins a destination group, changes
 * topic.parentId, moves coordinates, or cascades topic deletions itself.
 *
 * Apply this result, all other mutation changes, and base validation in ONE
 * revision-checked save. Unchanged objects retain their identity. This helper
 * cannot be used to silently repair unrelated invalid/dangling records.
 */
export function cleanupCanvasMembershipAfterTopicChanges(previous, candidate) {
  const before = inspectMembership(previous);
  const after = indexState(candidate);
  const deleted = new Set();
  const reparented = new Set();
  for (const [id, topic] of before.topics) {
    const next = after.topics.get(id);
    if (!next) deleted.add(id);
    else if (canvasScope(topic.parentId) !== canvasScope(next.parentId)) reparented.add(id);
  }
  let changed = false;
  const groups = [];
  for (const group of after.groups) {
    const scope = canvasScope(group.parentId);
    if (deleted.has(scope)) {
      changed = true;
      continue;
    }
    if (!hasExplicitCanvasMembership(group)) {
      groups.push(group);
      continue;
    }
    validateMemberList(group);
    const memberIds = group.memberIds.filter(id => !deleted.has(id) &&
      !(reparented.has(id) && canvasScope(after.topics.get(id).parentId) !== scope));
    if (memberIds.length === group.memberIds.length) groups.push(group);
    else {
      changed = true;
      groups.push({...group, memberIds});
    }
  }
  const result = changed ? {...candidate, canvasGroups: groups} : candidate;
  validateCanvasMembership(result);
  return result;
}
