// Site-specific settings for the EPPP study guide.
export const CONFIG = {
  // OAuth client ID from Google Cloud Console (APIs & Services > Credentials > OAuth client ID > Web application).
  // Authorized JavaScript origins must include https://doctorstevie.com
  googleClientId: '',

  // SHA-256 hashes of the lowercased Gmail addresses that may sign in.
  // Hashes are used so the addresses themselves are not published in the repo.
  // To get a hash, open /eppp/ and run in the browser console:  await epppHash('name@gmail.com')
  allowedEmailHashes: [],

  // How long a sign-in lasts on a device before Google is asked again.
  sessionDays: 30,

  // Defaults; each can be changed in Settings inside the app.
  defaults: {
    examDate: '2027-01-15',
    sessionSize: 25,
    dailyNew: 0,          // 0 = work it out from the exam date and how much is left
    examWeekday: 0,       // 0 = Sunday
  },

  // A section's exam unlocks once this share of its concepts has been studied
  // and the average mastery of those concepts reaches the threshold.
  unlock: { coverage: 0.8, mastery: 60 },

  // Real exam pacing: 225 questions in 4 hours 15 minutes.
  secondsPerQuestion: 68,
};
