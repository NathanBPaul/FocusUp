// Mode identity; website and content settings are stored separately.
export const PROFILES = Object.freeze({
  focus: Object.freeze({ id: "focus", name: "Focus" }),
  personal: Object.freeze({ id: "personal", name: "Personal" }),
  study: Object.freeze({ id: "study", name: "Study" }),
});
export const DEFAULT_PROFILE_ID = "personal";
export const isProfileId = (id) => Object.prototype.hasOwnProperty.call(PROFILES, id);
export const modeName = (id) => `${PROFILES[isProfileId(id) ? id : DEFAULT_PROFILE_ID].name} Mode`;
