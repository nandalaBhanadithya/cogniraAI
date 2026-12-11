import { adminRoles, verifiedAccount } from './access.mjs';

const actions = new Set(['get_certificate_templates', 'save_certificate_template']);
export const isCertificateTemplateAction = (action) => actions.has(action);

const copyFields = ['issuer', 'title', 'introduction', 'completion', 'signatureLabel', 'signerName', 'signerRole'];
const assetFields = ['logoUrl', 'secondaryLogoUrl', 'stampUrl', 'signatureUrl'];
const enabledFields = ['completionDate', 'certificateId', 'qrCode', 'instructorName', 'gradeScore', 'courseDuration'];
const automationFields = ['autoGenerateOnComplete', 'autoEmailStudent', 'allowLinkedInShare'];
const text = (value, limit = 120) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const booleans = (source, keys) => Object.fromEntries(keys
  .filter((key) => typeof source?.[key] === 'boolean')
  .map((key) => [key, source[key]]));

export async function handleCertificateTemplates(req, db, { action, courseId, template }) {
  const user = await verifiedAccount(req, db);
  if (!user) return Response.json({ error: 'Sign in to sync certificate templates.' }, { status: 401 });
  if (typeof courseId !== 'string' || !courseId.trim() || courseId.length > 200) {
    return Response.json({ error: 'Invalid course.' }, { status: 400 });
  }
  const records = db.collection('certificate_templates');
  if (action === 'get_certificate_templates') {
    const templates = await records.find({ _id: { $in: [...new Set(['__default__', courseId])] } })
      .project({ _id: 0 }).toArray();
    return Response.json({ ok: true, templates });
  }
  const teacher = user.role === 'teacher';
  if (!adminRoles.includes(user.role) && (!teacher || courseId === '__default__')) {
    return Response.json({ error: 'Only administrators can edit the default template. Teachers can edit course templates.' }, { status: 403 });
  }
  if (teacher && !await db.collection('playlists').findOne({ _id: courseId }, { projection: { _id: 1 } })) {
    return Response.json({ error: 'This course is unavailable.' }, { status: 404 });
  }
  if (!template || typeof template !== 'object' || !text(template.copy?.title, 80)) {
    return Response.json({ error: 'Certificate title is required.' }, { status: 400 });
  }
  const assets = {};
  for (const key of assetFields) {
    const asset = template[key] ?? '';
    if (typeof asset !== 'string' || (asset && !/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(asset)) || asset.length > 500_000) {
      return Response.json({ error: 'Upload a valid PNG, JPEG, or WebP image for each certificate asset.' }, { status: 400 });
    }
    assets[key] = asset;
  }
  const approvalMode = template.approvalMode === 'cohort' ? 'cohort' : 'universal';
  const saved = {
    id: `tpl-${courseId}`,
    courseId,
    name: text(template.name),
    layoutVersion: 2,
    accentTheme: template.accentTheme === 'purple' ? 'purple' : 'gold',
    ...(!teacher && { approvalMode, mode: approvalMode, automation: booleans(template.automation, automationFields) }),
    ...assets,
    watermarkText: typeof template.watermarkText === 'string' ? text(template.watermarkText) : null,
    stampDataUrl: assets.stampUrl,
    copy: Object.fromEntries(copyFields.filter((key) => typeof template.copy[key] === 'string')
      .map((key) => [key, text(template.copy[key], key === 'title' ? 80 : 120)])),
    skills: (Array.isArray(template.skills) ? template.skills : []).map((skill) => text(skill, 32)).filter(Boolean).slice(0, 6),
    enabledFields: { ...booleans(template.enabledFields, enabledFields), studentName: true, courseName: true },
    updated_at: new Date().toISOString(),
    updatedBy: user.id,
  };
  await records.updateOne({ _id: courseId }, { $set: saved }, { upsert: true });
  const current = teacher ? await records.findOne({ _id: courseId }, { projection: { _id: 0 } }) : saved;
  return Response.json({ ok: true, template: current });
}
