import type {
  Challenge,
  Comprehension,
  DeviceUse,
  Effort,
  Environment,
  IntendedSpeakers,
  ListeningTarget,
  Repetition,
} from '../types/feedback.ts'

/** Display text for the stored feedback codes. Labels can change; codes never do. */

export const ENVIRONMENT_LABELS: Record<Environment, string> = {
  restaurant: 'Restaurant',
  classroom: 'Classroom',
  workplace: 'Workplace',
  transportation: 'Transportation',
  outdoors: 'Outdoors',
  home: 'Home',
  social_gathering: 'Social gathering',
  other: 'Other',
}

export const LISTENING_TARGET_LABELS: Record<ListeningTarget, string> = {
  one_person: 'One person',
  group_conversation: 'A group conversation',
  announcement: 'Announcements',
  media: 'Media (TV, film, music, a talk)',
  other: 'Something else',
  not_applicable: 'Not applicable',
}

export const CHALLENGE_LABELS: Record<Challenge, string> = {
  following_one_speaker: 'Following one speaker',
  competing_conversations: 'Competing conversations',
  background_noise: 'Background noise',
  unclear_speech: 'Unclear speech',
  distance: 'Distance from the speaker',
  reverberation: 'Echo or reverberation',
  fatigue: 'Fatigue',
  other: 'Something else',
}

export const REPETITION_LABELS: Record<Repetition, string> = {
  yes: 'Yes',
  no: 'No',
  unknown: "Don't know",
  not_applicable: 'Not applicable',
}

export const COMPREHENSION_LABELS: Record<Comprehension, string> = {
  almost_everything: 'Almost everything',
  most: 'Most of it',
  about_half: 'About half',
  very_little: 'Very little',
  none: 'None of it',
  not_applicable: 'Not applicable',
  prefer_not_to_answer: 'Prefer not to answer',
}

export const EFFORT_LABELS: Record<Effort, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  not_applicable: 'Not applicable',
  prefer_not_to_answer: 'Prefer not to answer',
}

export const DEVICE_USE_LABELS: Record<DeviceUse, string> = {
  hearing_aids: 'Hearing aids',
  cochlear_implant: 'Cochlear implant',
  other_device: 'Another device',
  no_device: 'No device',
  unknown: "Don't know",
  prefer_not_to_answer: 'Prefer not to answer',
}

export const INTENDED_SPEAKERS_LABELS: Record<IntendedSpeakers, string> = {
  one: 'One',
  multiple: 'More than one',
  not_applicable: 'Not applicable',
  unknown: "Don't know",
}

export const NO_ENVIRONMENT_LABEL = 'Not specified'

export function environmentLabel(environment: Environment | null): string {
  return environment === null ? NO_ENVIRONMENT_LABEL : ENVIRONMENT_LABELS[environment]
}
