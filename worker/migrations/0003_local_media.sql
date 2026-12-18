-- Serve salon media from this site instead of the old Netlify host.
UPDATE services SET image_url = REPLACE(image_url, 'https://fiveseasonsalon.netlify.app/Assests', '/salon') WHERE image_url LIKE 'https://fiveseasonsalon.netlify.app/%';
UPDATE website_content SET value_json =
  REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(value_json,
    'https://fiveseasonsalon.netlify.app/Assests/Video/1.mp4', '/salon/video/session-1.mp4'),
    'https://fiveseasonsalon.netlify.app/Assests/Video/2.mp4', '/salon/video/session-2.mp4'),
    'https://fiveseasonsalon.netlify.app/Assests/Video/3.mp4', '/salon/video/session-3.mp4'),
    'https://fiveseasonsalon.netlify.app/Assests/Video/4.mp4', '/salon/video/session-4.mp4'),
    'https://fiveseasonsalon.netlify.app/Assests/fiveseason.mp4', '/salon/video/hero.mp4'),
    'https://fiveseasonsalon.netlify.app/Assests/coverpage.jpg', '/salon/cover.jpg'),
    'https://fiveseasonsalon.netlify.app/Assests', '/salon')
WHERE value_json LIKE '%fiveseasonsalon.netlify.app%';
