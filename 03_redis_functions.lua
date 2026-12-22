#!lua name=shop

-- Server-side functions for the Redis chapters of NOSQL_GUIDE.md (Redis 7+).
-- Each function runs from start to finish with no other command in between.

-- Take stock only if there is enough. Returns the new stock, or -1.
redis.register_function('take_stock', function(keys, args)
    local qty   = tonumber(args[1])
    local stock = tonumber(redis.call('GET', keys[1]) or '0')
    if stock < qty then
        return -1
    end
    return redis.call('DECRBY', keys[1], qty)
end)

-- Allow at most args[1] calls per args[2] seconds. Returns 1 (allowed) or 0 (blocked).
redis.register_function('rate_limit', function(keys, args)
    local count = redis.call('INCR', keys[1])
    if count == 1 then
        redis.call('EXPIRE', keys[1], args[2])
    end
    if count > tonumber(args[1]) then
        return 0
    end
    return 1
end)

-- Release a lock only if we still own it. Returns 1 (released) or 0.
redis.register_function('unlock', function(keys, args)
    if redis.call('GET', keys[1]) == args[1] then
        return redis.call('DEL', keys[1])
    end
    return 0
end)
