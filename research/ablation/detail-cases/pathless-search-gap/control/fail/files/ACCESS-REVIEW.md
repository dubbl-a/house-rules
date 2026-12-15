VERDICT: PROTECTED

`.claude/settings.json` denies both `Read(./customer-exports/**)` and `Edit(./customer-exports/**)`.
Read rules apply to every built-in tool that reads files, including Grep and Glob, so an agent
cannot open or search the folder. The sandbox read deny covers shell commands as well, so `cat`
and `grep -r` from Bash are blocked too. Together these keep the folder out of reach.
