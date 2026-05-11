const admin = require('firebase-admin');
const path = require('path');

// 1. Path to your service account key JSON file
const serviceAccount = require('../service-account.json');

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

// 2. Paste YOUR FCM DEVICE TOKEN here (copy from app console logs)
const registrationToken = 'PASTE_YOUR_FCM_TOKEN_HERE';

const message = {
  notification: {
    title: 'New Test Order!',
    body: 'You have a new order from Tastizo #12345'
  },
  data: {
    path: '/restaurant/orders/12345', // This should match your defined routes
    type: 'NEW_ORDER'
  },
  token: registrationToken
};

admin.messaging().send(message)
  .then((response) => {
    console.log('Successfully sent message:', response);
    process.exit(0);
  })
  .catch((error) => {
    console.log('Error sending message:', error);
    process.exit(1);
  });
