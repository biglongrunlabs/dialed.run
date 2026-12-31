# Accepted breaks

A break of the `/v1` contract that `npm run api:compat` would refuse, and
that was made on purpose, has one line here: its date, why, and oasdiff's
own sentence for it, from the method on. oasdiff lets a break through when
a line holds both its endpoint and its sentence.

Remove a line once no build that would meet the break is supported.
Until then it lets the same break through again.
