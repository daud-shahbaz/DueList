importScripts('storage.js');

chrome.alarms.create('checkDeadlines', { periodInMinutes: 1440 });

chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'checkDeadlines') checkUpcomingDeadlines();
});

chrome.runtime.onStartup.addListener(() => checkUpcomingDeadlines());
chrome.runtime.onInstalled.addListener(() => checkUpcomingDeadlines());

async function checkUpcomingDeadlines() {
    try {
        const missions = await DueListStorage.load();
        if (!missions || missions.length === 0) return;

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        for (const mission of missions) {
            if (mission.status !== 'pending') continue;
            if (!mission.deadline) continue;

            const parts = mission.deadline.split('-');
            if (parts.length !== 3) continue;
            const [year, month, day] = parts.map(Number);
            if (!year || !month || !day) continue;

            const deadlineDate = new Date(year, month - 1, day);
            if (isNaN(deadlineDate.getTime())) continue;
            deadlineDate.setHours(0, 0, 0, 0);

            const daysDiff = Math.round((deadlineDate - today) / (1000 * 60 * 60 * 24));

            if (daysDiff === 0 || daysDiff === 1 || daysDiff === 3) {
                showNotification(mission, daysDiff);
            }
        }
    } catch (error) {
        console.error('DueList: error checking deadlines:', error);
    }
}

function showNotification(mission, daysLeft) {
    let message = '';
    if (daysLeft === 0) message = `TODAY is the deadline for ${mission.title}!`;
    else if (daysLeft === 1) message = `TOMORROW: ${mission.title} deadline`;
    else if (daysLeft === 3) message = `${mission.title} due in 3 days`;

    chrome.notifications.create(`deadline-${mission.id}-${daysLeft}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: 'DueList reminder',
        message,
        requireInteraction: true
    });
}

chrome.notifications.onClicked.addListener(() => {
    chrome.action.openPopup();
});
